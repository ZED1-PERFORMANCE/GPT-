
'use strict'
const $=s=>document.querySelector(s), view=$('#view'),modal=$('dialog'),call=window.desk.call
const esc=v=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
const json=v=>JSON.stringify(v,null,2)
const names={home:'工作概览',ledger:'经营账本',tasks:'任务与复盘',knowledge:'长期知识库',skills:'Skills 版本',accounts:'对标账号',videos:'视频样本',studio:'AI 创作室',captions:'字幕与剪辑',settings:'设置与备份'}
const extra={skillVersions:'发布历史',sources:'导入原稿',analyses:'拆解记录',revisions:'改动历史',imports:'迁移记录',usage:'模型用量'}
const states={confirmed:'已确认',inbox:'收件箱',pending:'待审核',archived:'已归档',active:'已启用',candidate:'候选',completed:'已完成',in_progress:'进行中',failed:'失败',brand:'品牌',creator:'创作者',todo:'待办'}
const modes={chat:'经营问答',director:'短视频分镜',weekly:'近七天样本周报',draft:'提炼候选 Skill',video:'视频拆解',evaluate:'评审候选 Skill',test:'连接测试'}
const templates=['V001　产品演示','V002　场景故事','V003　常见疑问','V004　细节对比','V005　用户反馈']
const money=v=>v==null?'待补全':'¥'+(v/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const day=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
let data,settings,page='home',timer,filter='',limit=45,review,aiBusy=false
const btn=(act,label,id='',cls='')=>`<button type="button" data-act="${esc(act)}" data-id="${esc(id)}" class="${cls}">${esc(label)}</button>`
const go=(key,label,cls='')=>btn('go',label||names[key]||extra[key],key,cls)
const group=(...items)=>`<div class="actions">${items.join('')}</div>`
const card=(a,b,c='')=>`<div class="card"><small>${a}</small><strong>${esc(b)}</strong><small>${esc(c)}</small></div>`
const hint=s=>`<p>${esc(s)}</p>`
const get=(t,id)=>data[t].find(r=>r.id===id)
const title=r=>r.title||r.name||r.record?.title||r.slug||r.task||r.kind||r.url||r.createdAt||r.id
const badge=t=>`<span class="pill">${esc(states[t]||t)}</span>`
const row=(a,b)=>`<div class="row">${a}${b}</div>`
const newBtn=(t=page)=>btn('edit','＋ 新建记录',t,'primary')
const form=(act,body,label='保存',id='')=>`<form data-op="${act}" data-id="${esc(id)}"><div class="fields">${body}</div><button class="primary">${esc(label)}</button></form>`
function note(s){clearTimeout(timer);const t=$('#toast');t.textContent=s;t.hidden=false;timer=setTimeout(()=>t.hidden=true,4200)}
function error(e){const s=e.message||String(e);if(modal.open)$('dialog .error').textContent=s;else note(s)}
function show(name,body){modal.innerHTML=row(`<h2>${esc(name)}</h2>`,btn('close','关闭'))+body+'<p class="error" role="alert"></p>';if(!modal.open)modal.showModal();modal.scrollTop=0}
function details(name,text){show(name,`<pre>${esc(text)}</pre>`)}
function field(key,label,type='text',v='',opts={}){
 const at=`name="${key}" ${opts.required?'required':''} ${opts.placeholder?`placeholder="${esc(opts.placeholder)}"`:''}`
 let el
 if(typeof type==='object'){
  const kv=Array.isArray(type)?Object.fromEntries(type.map(x=>[x,states[x]||x])):{...type}
  if(v&&!Object.hasOwn(kv,v))kv[v]=v
  el=`<select ${at}>${Object.entries(kv).map(([k,label])=>`<option value="${esc(k)}" ${k===String(v)?'selected':''}>${esc(label)}</option>`).join('')}</select>`
 }else if(type==='area')el=`<textarea rows="${opts.rows||4}" ${at}>${esc(v)}</textarea>`
 else if(type==='check')el=`<input type="checkbox" ${at} ${v===true?'checked':''}>`
 else el=`<input type="${type}" ${at} value="${esc(v)}" ${type==='number'?'step="0.01" min="0"':''} autocomplete="off">`
 return `<label class="${opts.wide||type==='area'?'wide':''}">${esc(label)} ${el}</label>`
}
const specs={
 knowledge:[['title','标题'],['kind','类别',['fact','reference','rule','experience']],['scope','适用范围'],['status','审核状态',['inbox','pending','confirmed','archived']],['source','来源'],['tags','标签（逗号分隔）'],['content','正文','area'],['includeInAI','已确认后允许作为 AI 记忆','check']],
 tasks:[['title','任务名称'],['taskType','任务类型'],['status','状态',['todo','in_progress','completed','failed']],['metric','衡量指标'],['input','输入与目标','area'],['output','执行结果或模型原文','area'],['userEdit','人工修订','area'],['result','复盘结论','area'],['allowAI','允许已完成的复盘与修订进入记忆','check']],
 skills:[['title','名称'],['slug','固定标识（同一规则沿用标识）'],['content','规则、步骤与验收条件','area']],
 accounts:[['name','名称'],['accountType','类型',['brand','creator']],['handle','账号'],['url','主页'],['platform','平台'],['followers','粉丝数','number'],['notes','观察记录','area']],
 videos:[['title','标题'],['accountId','关联账号'],['url','视频地址'],['publishedAt','发布时间'],['views','播放量','number'],['likes','点赞','number'],['comments','评论数','number'],['shares','分享','number'],['sourceDate','采集日期'],['source','来源'],['description','描述','area'],['transcript','口播原文','area'],['topComments','代表评论','area']],
 ledger:[['title','项目'],['day','记账日期','date'],['sales','销售额（元）','number'],['refund','退款（元）','number'],['cost','货品成本（元，未知留空）','number'],['fees','其他费用（元，未知留空）','number'],['notes','备注','area']]
}
function edit(t,id='',seed={}){
 const obj=id?get(t,id):{day:day(),sales:0,refund:0,sourceDate:day(),...seed}
 const body=specs[t].map(([k,l,ty])=>{
  if(k==='accountId')ty={'':'未关联',...Object.fromEntries(data.accounts.map(a=>[a.id,a.name]))}
  let v=obj[k]??''
  if(Array.isArray(v))v=v.join(', ')
  if(t==='ledger'&&ty==='number'&&v!=='')v=(v/100).toFixed(2)
  return field(k,l,ty,v,{required:['title','name','slug','day','sales','refund'].includes(k)||t==='skills'&&k==='content',rows:k==='content'?10:4})
 }).join('')
 show((id?'编辑 · ':'新建 · ')+names[t],form('save',body,'保存到本机',t+':'+id))
}
function totals(){
 const sum=k=>data.ledger.reduce((a,b)=>a+b[k],0)
 const missing=data.ledger.filter(r=>r.fees==null||r.cost==null).length
 const net=sum('sales')-sum('refund')
 return `<div class="grid">${card('销售额',money(sum('sales')))}${card('退款',money(sum('refund')))}${card('净销售额',money(net))}${card('扣除已列成本费用后',money(missing||!data.ledger.length?null:net-sum('cost')-sum('fees')),missing?missing+' 条成本或费用待补':'按全部记录汇总')}</div>`
}
function home(){
 const empty=!Object.keys(specs).some(k=>data[k].length)
 const pending=data.tasks.filter(x=>!['completed','archived'].includes(x.status))
 const short=(t,rows,none)=>`<div class="card">${row('<h3>'+names[t]+'</h3>',go(t,'查看全部 →','link'))}${rows.slice(0,5).map(r=>`<div class="line">${row(btn('view',String(title(r)).slice(0,26),t+':'+r.id,'link'),badge(r.status||'—'))}</div>`).join('')||hint(none)}</div>`
 return `<div class="hero"><small>WORKSPACE　 /　 ${day()}</small><h2>${empty?'从已有的工作开始':'今天，先完成一件事'}</h2>${hint(empty?'选择旧版项目根目录，核对记录数后导入。原文件会留在原处，也可以直接新建任务。':'还有 '+pending.length+' 件任务待处理。记录行动结果，把有效经验整理成可复用的规则。')}${group(empty?btn('setup','复制到桌面并导入 v0.3 →'):btn('edit','＋ 新建任务','tasks'),empty?btn('edit','新建任务','tasks'):go('studio','打开创作室'))}</div>
 <div class="grid">${card('待处理任务',pending.length)}${card('已确认知识',data.knowledge.filter(r=>r.status==='confirmed').length)}${card('启用中的 Skills',data.skills.filter(r=>r.status==='active').length)}${card('视频样本',data.videos.length)}</div>
 <div class="split">${short('tasks',pending,'新建任务，写下今天要验证的目标。')}${short('knowledge',data.knowledge,'导入资料，确认后可用于长期记忆。')}</div>
 <div class="card">${row('<h3>数据管理</h3>',group(btn('setup','桌面迁移'),btn('check','本地自检'),btn('backup','备份到文件'),go('settings','更多设置')))}</div>`
}


function list(){
 const t=page,rec=data[t].filter(r=>!filter||JSON.stringify(r).toLowerCase().includes(filter.toLowerCase()))
 $('#list').innerHTML=`<p>共 ${rec.length} 条</p>`+rec.slice(0,limit).map(r=>{
  const key=t+':'+r.id,candidate=['candidate','pending'].includes(r.status)
  const actions=[btn('view','详情',key)]
  if(specs[t]&&(t!=='skills'||candidate))actions.push(btn('edit','编辑',key),btn('remove','删除',key,'danger'))
  if(t==='skills'){
   if(candidate)actions.push(btn('ai','AI 评审',key),btn('publish','审批发布',key,'primary'))
   else if(r.status==='archived'&&r.approvedAt)actions.push(btn('rollback','回滚至此版',key))
  }
  if(['skills','skillVersions','sources','tasks'].includes(t))actions.push(btn('copy','生成候选副本',key))
  if(t==='knowledge'&&r.attachment)actions.push(btn('download','另存附件',key))
  if(t==='videos')actions.push(btn('ai','AI 拆解',key))
  if(t==='tasks'&&r.output)actions.push(btn('subtitle','制作字幕',key))
  const info=t==='ledger'?`${r.day}　销售 ${money(r.sales)}　退款 ${money(r.refund)}　成本 ${money(r.cost)}　费用 ${money(r.fees)}`:
  t==='usage'?`${r.provider}　${r.model}　输入 ${r.promptTokens??'—'}　输出 ${r.completionTokens??'—'}`:
  [r.accountName,r.version,r.slug,r.reason,r.publishedAt,r.model,r.kind,r.updatedAt||r.createdAt].filter(Boolean).join(' · ')
  const body=r.content||r.text||r.result||r.output||r.input||r.description||r.notes||r.handle||r.error||''
  return `<article>${row(`<h3>${esc(title(r))}</h3>`,badge(r.status||r.accountType||names[t]||extra[t]))}<small>${esc(info)}</small>${hint(String(body).slice(0,260))}${group(...actions)}</article>`
 }).join('')+(!rec.length?'<div class="empty">暂无匹配记录</div>':'')+(rec.length>limit?btn('more','加载更多'):'')
}
function collection(t){
 const a=specs[t]?[newBtn()]:[]
 if(t==='knowledge')a.push(btn('upload','添加附件'),btn('memory','预览记忆'))
 if(t==='skills')a.push(go('skillVersions'),go('sources'))
 if(['videos','accounts'].includes(t))a.push(btn('csv','导入 CSV'))
 if(t==='videos')a.push(go('analyses'),btn('week','生成周报'))
 if(t==='tasks')a.push(go('studio'),go('revisions'))
 if(extra[t])a.push(go(({skillVersions:'skills',sources:'skills',analyses:'videos'})[t]||'settings','返回'))
 return (t==='ledger'?totals():'')+hint(({knowledge:'仅已确认且勾选授权的知识可进入记忆。附件以原件保存，文本类文件同时提取前 10 万字符。',skills:'编辑候选版本，经人工审批后发布。同一标识仅启用一个版本，历史版本可回滚。',tasks:'保存输入、输出和人工修订。选择允许后，已完成任务的复盘可用于记忆。',sources:'原稿只作资料保存，需要创建候选副本并审批后才能启用。',videos:'记录数据和口播后，可在发送前核对 AI 将要分析的内容。'})[t]||'')+`<div class="bar">${group(...a)}<input id="search" placeholder="搜索全部字段…" value="${esc(filter)}"></div><div id="list"></div>`
}
function studio(mode='chat',r={}){
 const types=r.id||mode==='test'?{[mode]:modes[mode]}:Object.fromEntries(['chat','director','weekly','draft'].map(k=>[k,modes[k]]))
 return `<div class="card"><h3>${esc(r.title||'新建创作任务')}</h3>${hint('每次发送前都会展示完整请求。生成结果保存在任务与复盘中。未配置模型时，其余离线功能可正常使用。')}`+form('plan',
 field('provider','模型服务',{deepseek:'DeepSeek',openai:'OpenAI'},settings.openai&&!settings.deepseek?'openai':'deepseek')+
 field('mode','任务',types,mode)+
 (mode==='test'?'':field('title','任务名称','text',r.title||'')+field('slug','候选 Skill 标识（选填）','text',r.slug||'')+
 field('template','创作参考（选填）',{'':'自由输入',...Object.fromEntries(templates.map(t=>[t,t]))},'',{wide:true})+
 field('text','目标、材料与限制','area','',{rows:8})+field('useMemory','附上授权记忆及已启用的 Skills','check',false,{wide:true})),'预览发送内容',r.id||'')+'</div>'
}
function captions(text=''){
 return `<div class="card"><h3>为剪映制作 SRT 字幕</h3>${hint('一行对应一条字幕，等长排布。导出后在剪映中选择导入本地字幕，按实际语速微调时间。')}`+
 form('caption',field('seconds','每条时长（秒）','number',3,{required:true})+field('text','字幕内容','area',text,{required:true,rows:13}),'预览字幕')+'</div>'
}
function preferences(){
 return `<div class="card"><h3>备份与恢复</h3>${hint('每天首次启动、导入前和恢复前都会自动备份。完整快照含资料与附件，不含密钥。快照未加密，请妥善保存并定期另存至其他磁盘。')}${group(btn('backup','备份到文件','','primary'),btn('folder','自动备份目录'),btn('restore','从快照恢复'),btn('import','导入 v0.3 根目录'))}<br>${group(btn('desktop','复制到桌面'),btn('check','本地自检'),go('imports'),go('revisions'),go('usage'),btn('test','模型连接测试'))}</div>
 <div class="split">${['deepseek','openai'].map(k=>`<div class="card">${row(`<h3>${k==='deepseek'?'DeepSeek':'OpenAI'}</h3>`,badge(settings[k]?'已配置':'未配置'))}${form('config',field('model','模型 ID','text',settings[k],{wide:true,required:true})+field('key','API 密钥（使用本机加密）','password','',{wide:true,required:true}),'保存配置',k)}<br>${btn('clear','移除配置',k,'danger')}</div>`).join('')}</div>`
}
function render(){
 const tab=names[page]||extra[page]
 $('nav').innerHTML=Object.entries(names).map(([k,v],i)=>(['工作空间','','','积累与复用','','内容研究','','创作工具','','系统'][i]?`<small>${['工作空间','','','积累与复用','','内容研究','','创作工具','','系统'][i]}</small>`:'')+`<button data-act="go" data-id="${k}" class="${page===k?'current':''}"><i>${String(i+1).padStart(2,'0')}</i>${v}</button>`).join('')
 $('header').innerHTML=`<h1>${tab}</h1>`+group(`<small>${new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</small>`,btn('backup','数据备份'))
 view.dataset.page=page
 view.innerHTML=page==='home'?home():page==='studio'?studio():page==='settings'?preferences():page==='captions'?captions():collection(page)
 if($('#list'))list()
}
function nav(t){page=t;filter='';limit=45;render();window.scrollTo(0,0)}
async function refresh(){({data,settings}=await call('all'));render()}
function csv(input){
 let rows=[],row=[],s='',q=false
 const src=input.replace(/^\uFEFF/,'')+'\n'
 for(let i=0;i<src.length;i++){
  const c=src[i]
  if(c==='"'){if(q&&src[i+1]==='"'){s+='"';i++}else q=!q}
  else if(!q&&c===','){row.push(s.trim());s=''}
  else if(!q&&c==='\n'){row.push(s.trim());s='';if(row.some(Boolean))rows.push(row);row=[]}
  else s+=c
 }
 if(q||rows.length<2)throw Error('CSV 引号不匹配或缺少数据行')
 const keys=rows.shift()
 if(new Set(keys).size!==keys.length||rows.some(row=>row.length!==keys.length))throw Error('CSV 列名重复或列数不一致')
 return rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]])))
}
function srt(text,sec){
 const len=Math.round(Number(sec)*1000)
 if(!text.trim()||!Number.isSafeInteger(len)||len<50)throw Error('请填写字幕和有效时长')
 const time=n=>[Math.floor(n/3600000),Math.floor(n/60000)%60,Math.floor(n/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+','+String(n%1000).padStart(3,'0')
 return text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map((x,i)=>`${i+1}\r\n${time(i*len)} --> ${time((i+1)*len)}\r\n${x}\r\n`).join('\r\n')
}


async function action(b){
 const {act,id:key}=b.dataset,[t,id]=key.split(':'),r=id?get(t,id):null
 if(['setup','check','import'].includes(act)){
  const result=await call(act)
  if(result){await refresh();details(result.title,result.body)}
  return
 }
 if(act==='go')return nav(key)
 if(act==='close')return modal.close()
 if(act==='more'){limit+=45;return list()}
 if(act==='edit')return edit(t,id)
 if(act==='view')return show(title(r),`<pre>${esc(r.content||r.output||r.text||r.description||r.notes||json(r))}</pre>${r.evaluation?.text?'<h3>评审意见</h3><pre>'+esc(r.evaluation.text)+'</pre>':''}<details><summary>完整记录</summary><pre>${esc(json(r))}</pre></details>`)
 if(act==='copy')return edit('skills','',{slug:r.slug,title:title(r),content:r.content||r.userEdit||r.result||r.output||''})
 if(act==='memory')return details('当前可用记忆',json(await call('memory',{text:filter})))
 if(act==='download')return call(act,{id})
 if(act==='subtitle'){nav('captions');view.innerHTML=captions(r.userEdit||r.output);return}
 if(['ai','week','test'].includes(act)){nav('studio');view.innerHTML=studio(act==='test'?'test':act==='week'?'weekly':t==='videos'?'video':'evaluate',r||{});return}
 if(act==='csv')return show('批量导入 '+names[page],hint('请使用 UTF-8 编码，首行支持以下列名。重复记录自动跳过。')+`<pre>${page==='accounts'?'name,account_type,handle,url,followers':'title,account_name,published_at,url,views,likes,transcript'}</pre>`+form('csv',field('file','CSV 文件','file','',{required:true,wide:true}),'导入到本机',page))
 if(act==='srt')return call('srt',{text:$('#srt').textContent})
 if(act==='send'){
  if(aiBusy)return
  aiBusy=true
  const payload=review
  modal.close();note('正在请求模型…')
  try{const result=await call('send',payload);await refresh();details('模型结果',result)}
  catch(e){await refresh();throw e}finally{aiBusy=false}
  return
 }
 let msg
 if(['publish','rollback','remove'].includes(act)){
  if(!confirm(({publish:'确认发布此规则并归档同标识的启用版',rollback:'确认回滚并替换同标识的启用版',remove:'确认删除此记录'})[act]+'？\n'+title(r)))return
  await call(act==='remove'?act:'activate',{type:t,id,rollback:act==='rollback'});msg='已更新'
 }else if(act==='clear'){
  if(!confirm('确认移除本机保存的密钥？'))return
  await call('config',{provider:key,clear:true});msg='已移除'
 }else if(['desktop','restore','backup','upload','folder'].includes(act)){
  msg=await call(act)
  if(act==='folder'){if(msg)throw Error(msg);return}
  if(!msg)return
  if(act==='upload')msg='附件已加入收件箱'
 }else return
 await refresh();note(msg)
}
async function submit(f){
 const {op,id:key}=f.dataset,[type,id]=key.split(':')
 const obj=Object.fromEntries(new FormData(f))
 if(op==='save'){
  const old=id?get(type,id):null
  for(const [k,,ty] of specs[type]){
   if(ty==='check')obj[k]=obj[k]==='on'
   else if(ty==='number')obj[k]=obj[k]===''?null:type==='ledger'?Math.round(+obj[k]*100):Number(obj[k])
   else if(typeof obj[k]==='string'&&!['area'].includes(ty))obj[k]=obj[k].trim()
   if(Array.isArray(old?.[k])&&obj[k]===old[k].join(', '))obj[k]=old[k]
   else if(k==='tags')obj[k]=obj[k].split(/[,，]/).map(s=>s.trim()).filter(Boolean)
  }
  if(type==='videos')obj.accountName=get('accounts',obj.accountId)?.name||(!old?.accountId?old?.accountName:'')||''
  await call('change',{type,id,fields:obj})
  modal.close();await refresh();note('已保存')
 }else if(op==='csv'){
  const rows=csv(await obj.file.text())
  if(!rows.some(r=>key==='accounts'?r.name:r.title||r.url))throw Error('请检查 CSV 列名')
  const count=await call('csv',{type:key,rows});modal.close();await refresh();note(`新增 ${count} 条，跳过 ${rows.length-count} 条`)
 }else if(op==='config'){
  await call('config',{...obj,provider:key});await refresh();note('配置已保存')
 }else if(op==='caption'){
  show('字幕预览',`<pre id="srt">${esc(srt(obj.text,obj.seconds))}</pre>`+btn('srt','另存为 SRT','','primary'))
 }else if(op==='plan'){
  if(aiBusy)throw Error('已有任务生成中')
  obj.id=key;obj.useMemory=obj.useMemory==='on'
  if(obj.template)obj.text=obj.template+'\n'+obj.text
  const req=await call('plan',obj)
  review={...obj,reviewed:JSON.stringify(req)}
  show('确认发送至 '+obj.provider,hint('下方内容将发送至所选服务商，可能产生费用。请先检查敏感资料。')+`<pre>${esc(req.messages.map(m=>m.role+'\n'+m.content).join('\n\n'))}</pre>`+btn('send','确认发送 · '+req.model,'','primary'))
 }
}
document.addEventListener('input',e=>{if(e.target.id==='search'){filter=e.target.value;limit=45;list()}})
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-act]');if(!b)return
 b.disabled=true;action(b).catch(error).finally(()=>b.disabled=false)
})
document.addEventListener('submit',e=>{
 e.preventDefault();const b=e.target.querySelector('button');if(b.disabled)return
 b.disabled=true;submit(e.target).catch(error).finally(()=>b.disabled=false)
})
window.ready=refresh().catch(e=>{error(e);throw e})
