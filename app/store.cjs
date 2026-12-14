'use strict'
const {DatabaseSync}=require('node:sqlite')
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const {join}=path,uuid=()=>crypto.randomUUID(),now=()=>new Date().toISOString(),sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const legacy=['accounts','videos','analyses','usage','knowledge','tasks','skills','skillVersions']
const tables=[...legacy,'sources','ledger','revisions','imports']
function check(v,m){if(!v)throw new Error(m)}
const plain=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
function child(dir,n){
 check(typeof n==='string'&&n.length>0&&n!=='.'&&n!=='..'&&!/[\/\\:\x00-\x1f]/.test(n),'无效的文件名')
 const f=join(dir,n)
 check(!fs.lstatSync(f).isSymbolicLink(),'请使用普通目录和文件')
 return f
}
function valid(t,o){
 check(tables.includes(t)&&plain(o)&&typeof o.id==='string'&&/^[a-zA-Z0-9_-]{1,140}$/.test(o.id),'记录标识缺失或异常 '+t)
}
function inspect(db){
 check(db.prepare('PRAGMA user_version').get().user_version===1,'版本不匹配')
 check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','数据库完整性检查失败')
 const names=new Set()
 for(const r of db.prepare('SELECT * FROM files').iterate()){
  check(r.hash===sha(r.bytes),'附件校验失败');names.add(r.id)
 }
 for(const x of db.prepare('SELECT * FROM records').iterate()){
  const o=JSON.parse(x.body);valid(x.kind,o)
  check(x.id===o.id,'ID 不匹配')
  if(x.kind==='knowledge'&&o.attachment)check(names.has(o.attachment.diskName),'快照中缺少附件')
 }
 for(const x of db.prepare('SELECT * FROM originals').iterate())check(sha(x.content)===x.hash,'旧库原件校验失败')
 return db.prepare('SELECT kind,count(*) AS n FROM records GROUP BY kind').all()
}
function verify(file){
 const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
 try{db.exec('PRAGMA trusted_schema=OFF');return inspect(db)}finally{db.close()}
}
const schema="PRAGMA user_version=1;CREATE TABLE records(seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL CHECK(json_valid(body)), UNIQUE(kind,id));CREATE UNIQUE INDEX live ON records(json_extract(body,'$.slug')) WHERE kind='skills' AND json_extract(body,'$.status')='active';CREATE TABLE files(id TEXT PRIMARY KEY,hash TEXT NOT NULL,bytes BLOB NOT NULL);CREATE TABLE originals(hash TEXT PRIMARY KEY,content BLOB NOT NULL)"
class Store{
 constructor(dir){
  if(dir===null){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA trusted_schema=OFF;PRAGMA temp_store=MEMORY');this.db.exec(schema);return}
  fs.mkdirSync(dir,{recursive:true});this.dir=dir;this.backups=join(dir,'backups')
  fs.mkdirSync(this.backups,{recursive:true})
  const file=join(dir,'workspace.sqlite')
  if(!fs.existsSync(file)){
   check(!fs.existsSync(join(dir,'initialized')),'找不到原数据库，已停止自动初始化')
   const tmp=file+'.'+uuid()
   const fresh=new DatabaseSync(tmp)
   try{fresh.exec(schema)}finally{fresh.close()}
   verify(tmp);fs.renameSync(tmp,file)
  }
  this.db=new DatabaseSync(file)
  try{
   this.db.exec('PRAGMA trusted_schema=OFF;PRAGMA synchronous=FULL;PRAGMA busy_timeout=5000')
   inspect(this.db)
   fs.writeFileSync(join(dir,'initialized'),'1')
   const today=now().slice(0,10)
   if(!fs.readdirSync(this.backups).some(n=>n.startsWith(today+'-daily-')&&n.endsWith('.fgos')))this.backup('daily')
  }catch(e){this.db.close();throw e}
 }
 tx(fn){
  this.db.exec('BEGIN IMMEDIATE')
  try{const result=fn();this.db.exec('COMMIT');return result}catch(e){this.db.exec('ROLLBACK');throw e}
 }
 list(t){return this.db.prepare('SELECT body FROM records WHERE kind=? ORDER BY seq DESC').all(t).map(r=>JSON.parse(r.body))}
 get(t,id){const r=this.db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(t,id);return r&&JSON.parse(r.body)}
 all(){return Object.fromEntries(tables.map(t=>[t,this.list(t)]))}
 put(t,v){
  valid(t,v)
  this.db.prepare('INSERT INTO records(kind,id,body) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body').run(t,v.id,JSON.stringify(v))
  return v
 }
 add(t,v){return this.put(t,{...v,id:uuid(),createdAt:now(),updatedAt:now()})}
 revise(t,id,patch){
  const old=this.get(t,id);check(old,'记录不存在')
  this.add('revisions',{kind:t,record:old})
  return this.put(t,{...old,...patch,id,updatedAt:now()})
 }
 remove(t,id){
  const old=this.get(t,id);check(old,'记录不存在')
  if(t==='accounts')check(!this.list('videos').some(x=>x.accountId===id),'先处理关联视频')
  if(t==='videos')check(!this.list('analyses').some(x=>x.videoId===id),'已有拆解报告，保留原视频记录')
  if(t==='skills')check(['pending','candidate'].includes(old.status),'不能删除已发布版本')
  this.add('revisions',{kind:t,record:old,deleted:true})
  this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(t,id)
 }
 activate(id,rollback=false){
  return this.tx(()=>{
   const target=this.get('skills',id);check(target&&target.slug&&target.content,'缺少规则标识或正文')
   check(rollback?target.status==='archived'&&target.approvedAt:['pending','candidate'].includes(target.status),'目标状态不允许此操作')
   const similar=this.list('skills').filter(x=>x.slug===target.slug)
   const past=this.list('skillVersions').filter(x=>x.slug===target.slug)
   const current=similar.find(x=>x.status==='active')
   const snapshot=(r,reason)=>this.add('skillVersions',{skillId:r.id,slug:r.slug,title:r.title,version:r.version,content:r.content,status:r.status,reason})
   let version=target.version
   if(!rollback){
    const vs=[...similar.filter(x=>x.approvedAt||x.status==='active'),...past].map(x=>/^(\d+)\.(\d+)\./.exec(x.version)).filter(Boolean).sort((a,b)=>b[1]-a[1]||b[2]-a[2])
    version=vs.length?vs[0][1]+'.'+(+vs[0][2]+1)+'.0':'1.0.0'
   }else{
    const prev=past.find(x=>x.skillId===id&&x.version===version)
    check(prev&&prev.content===target.content,'找不到一致的已发布快照')
   }
   if(current)snapshot(this.revise('skills',current.id,{status:'archived',approvedAt:current.approvedAt||now()}),'归档')
   const r=this.revise('skills',id,{status:'active',version,approvedAt:target.approvedAt||now()})
   snapshot(r,rollback?'回滚':'审批发布');return r
  })
 }
 blob(id,bytes){
  const r=this.db.prepare('SELECT hash FROM files WHERE id=?').get(id),hash=sha(bytes)
  if(r)check(r.hash===hash,'同名附件内容冲突')
  else this.db.prepare('INSERT INTO files VALUES(?,?,?)').run(id,hash,bytes)
 }
 attach(file){
  const n=path.basename(file),ext=path.extname(n).toLowerCase()
  check(fs.statSync(file).size<=100*1024*1024,'单个附件上限 100 MB')
  const b=fs.readFileSync(file),diskName=uuid()+ext,text=['.txt','.md','.csv','.json'].includes(ext)
  return this.tx(()=>{this.blob(diskName,b);return this.add('knowledge',{title:n,content:text?b.toString('utf8').slice(0,100000):'',kind:'reference',scope:'general',status:'inbox',includeInAI:false,attachment:{originalName:n,diskName,size:b.length,extractedText:text}})})
 }
 readImport(dir){
  const data=child(dir,'data'),raw=fs.readFileSync(child(data,'db.json')),hash=sha(raw)
  const doc=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''))
  const d=doc.database||doc
  check(plain(d)&&legacy.some(k=>Array.isArray(d[k])),'未找到可识别的旧版集合，导入已取消')
  const missing=legacy.filter(k=>!Object.hasOwn(d,k))
  for(const k of missing)d[k]=[]
  for(const k of legacy){
   check(Array.isArray(d[k]),'缺少旧库集合 '+k)
   const ids=new Set()
   for(const x of d[k]){valid(k,x);check(!ids.has(x.id),'旧库有重复 ID');ids.add(x.id)}
  }
  const files=[],sources=[]
  if(fs.existsSync(join(data,'uploads'))){
   const uploads=child(data,'uploads')
   for(const n of fs.readdirSync(uploads)){if(n!=='.gitkeep')files.push([n,child(uploads,n)])}
  }
  for(const x of d.knowledge)if(x.attachment)check(files.some(([n])=>n===x.attachment.diskName),'旧库附件缺失，请选择完整的 v0.3 文件夹')
  if(fs.existsSync(join(dir,'skills'))){
   const folder=child(dir,'skills')
   for(const slug of fs.readdirSync(folder)){
    const sub=child(folder,slug)
    if(fs.existsSync(join(sub,'SKILL.md'))){
     const b=fs.readFileSync(child(sub,'SKILL.md'));sources.push({slug,content:b.toString('utf8'),hash:sha(b)})
    }
   }
  }
  return {dir,d,raw,hash,files,sources,missing,counts:Object.fromEntries(legacy.map(k=>[k,d[k].length]))}
 }
 importAll(plan){
  const {d,raw,hash,files,sources,counts}=plan
  const known=!!this.db.prepare('SELECT hash FROM originals WHERE hash=?').get(hash)
  const manifest=trace(plan)
  if(known && this.list('imports').some(r=>r.manifest===manifest)){
   compare(this,plan)
   return '同一旧库已经导入，未重复写入'
  }
  this.backup('before-import')
  return this.tx(()=>{
   for(const [name,file] of files)this.blob(name,fs.readFileSync(file))
   for(const k of legacy)for(const x of d[k].slice().reverse()){
    const old=this.get(k,x.id)
    if(old)check(JSON.stringify(x)===JSON.stringify(old),'同一 ID 内容冲突，导入已整批撤回')
    else this.put(k,x)
    check(JSON.stringify(this.get(k,x.id))===JSON.stringify(x),'迁移校验失败')
   }
   for(const v of sources)if(!this.list('sources').some(x=>x.hash===v.hash&&x.slug===v.slug))this.add('sources',v)
   if(!known)this.db.prepare('INSERT INTO originals VALUES(?,?)').run(hash,raw)
   compare(this,plan)
   check(manifest===trace(this.readImport(plan.dir)),'导入时原目录发生变化，请关闭旧软件后再试')
   this.add('imports',{counts,hash,manifest,files:files.length,sources:sources.length,missing:plan.missing})
   inspect(this.db);return '导入完成，原件保持不变'
  })
 }
 backup(tag='manual',dest){
  const file=dest||join(this.backups,now().slice(0,10)+'-'+tag+'-'+uuid()+'.fgos')
  check(!fs.existsSync(file),'请选择新的文件名，已有备份保留')
  const tmp=file+'.'+uuid()+'.tmp'
  this.db.prepare('VACUUM INTO ?').run(tmp);verify(tmp);fs.renameSync(tmp,file)
  return file
 }
 restore(file){
  verify(file);if(this.dir)this.backup('before-restore')
  const from=new DatabaseSync(file,{readOnly:true})
  try{
   from.exec('PRAGMA trusted_schema=OFF;BEGIN')
   inspect(from)
   this.tx(()=>{
    this.db.exec('DELETE FROM records;DELETE FROM files;DELETE FROM originals')
    for(const r of from.prepare('SELECT kind,body FROM records ORDER BY seq').iterate())this.put(r.kind,JSON.parse(r.body))
    for(const r of from.prepare('SELECT * FROM files').iterate())this.blob(r.id,r.bytes)
    const put=this.db.prepare('INSERT INTO originals VALUES(?,?)')
    for(const x of from.prepare('SELECT * FROM originals').iterate())put.run(x.hash,x.content)
    inspect(this.db)
   })
  }finally{from.close()}
 }
 close(){this.db.close()}
}
function trace(plan){
 return sha(JSON.stringify([plan.hash,plan.files.map(([n,f])=>[n,sha(fs.readFileSync(f))]).sort(),plan.sources.map(s=>[s.slug,s.hash]).sort()]))
}
function compare(store,plan){
 const source=store.db.prepare('SELECT content FROM originals WHERE hash=?').get(plan.hash)
 check(source&&sha(source.content)===plan.hash,'旧库原件校验失败')
 for(const t of legacy)for(const item of plan.d[t]){
  check(JSON.stringify(store.get(t,item.id))===JSON.stringify(item),'存在已修改或缺失的记录，未覆盖。请核对 '+t+' / '+item.id)
 }
 const files=store.db.prepare('SELECT hash,bytes FROM files WHERE id=?')
 for(const [name,path] of plan.files){
  const copy=files.get(name)
  check(copy&&sha(copy.bytes)===sha(fs.readFileSync(path)),'附件核对未通过 '+name)
 }
 const sources=store.list('sources')
 for(const s of plan.sources)check(sources.some(v=>v.slug===s.slug&&v.hash===s.hash&&v.content===s.content),'规则原稿核对未通过 '+s.slug)
}
function selfTest(store,plan){
 const file=store.backup(plan?'after-import':'check')
 const reopened=new Store(store.dir)
 const scratch=new Store(null)
 try{
  const all=store.all()
  check(JSON.stringify(all)===JSON.stringify(reopened.all()),'重新打开数据库后数据不一致')
  if(plan)compare(reopened,plan)
  scratch.restore(file)
  check(JSON.stringify(scratch.all())===JSON.stringify(all),'快照恢复结果不一致')
  if(plan)compare(scratch,plan)
  const test=scratch.add('tasks',{title:'write-read-test'})
  scratch.revise('tasks',test.id,{status:'completed'})
  check(scratch.get('tasks',test.id).status==='completed','任务更新未通过')
  scratch.remove('tasks',test.id)
  check(!scratch.get('tasks',test.id),'任务删除未通过')
  check(JSON.stringify(store.all())===JSON.stringify(all),'原库有变化，请复核')
  const labels=['对标账号','视频样本','分析报告','模型用量','长期知识','任务记录','Skills','版本记录']
  const lines=legacy.map((k,i)=>labels[i]+'　'+(plan?plan.counts[k]+' / ':'')+all[k].length)
  const extra=plan?Object.keys(plan.d).filter(k=>!legacy.includes(k)):[]
  return [plan?'已按 ID 逐条核对原记录和内容。左列为核对通过数，右列为当前库总数。':'当前工作区记录数',...lines,
   ...(plan?['附件逐个校验通过　'+plan.files.length,'规则原稿核对通过　'+plan.sources.length,
    plan.missing.length?'源文件未含这些集合，按空集合处理　'+plan.missing.join('、'):'',
    extra.length?'仅随原始 JSON 保留的额外字段　'+extra.join('、'):'']:[]),
   '✓ SQLite 完整性与重新打开','✓ 快照恢复到隔离内存库并核对','✓ 在副本中新建、修改和删除任务','备份位置　'+file].filter(Boolean).join('\n')
 }finally{scratch.close();reopened.close()}
}
module.exports={Store,selfTest,verify,check,sha,uuid,now,legacy}
