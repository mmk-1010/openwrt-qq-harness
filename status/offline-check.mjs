// Run in a disposable, network-disabled Harness container only.
import {createServer} from 'node:http';
import {createServer as local} from 'node:net';
import {writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
const home='/data/dsh';
for (const dir of ['home/.dsh-qqbot/workspace','storages/router-status','skills/router-status/scripts']) mkdirSync(home+'/'+dir,{recursive:true});
copyFileSync('/fixtures/SKILL.md',home+'/skills/router-status/SKILL.md');
copyFileSync('/fixtures/query.mjs',home+'/skills/router-status/scripts/query.mjs');
const command='node /data/dsh/skills/router-status/scripts/query.mjs';
const mock=local(s=>s.end(JSON.stringify({epoch:Math.floor(Date.now()/1000),uptimeSec:180,cpuPct:3,wanUp:true,maxTempC:43,clashProcess:true})));
mock.listen(home+'/storages/router-status/query.sock');
let passed=false, count=0;
const http=createServer(async(req,res)=>{
  let text='';for await(const b of req) text+=b;
  const payload=JSON.parse(text);
  const context=JSON.stringify(payload.messages);
  const tool=payload.messages.filter(m=>m.role==='tool').at(-1);
  const last=JSON.stringify(tool?.content || '');
  const found=context.includes('router-status');
  const loaded=last.includes(command);
  const sampled=last.includes('最高温度') && last.includes('43') && last.includes('WAN已连接');
  console.log({round:++count,found,loaded,sampled});
  let call;
  if (!tool && found) call=['skill',{name:'router-status'}];
  else if (loaded && count<6) call=['bash',{description:'查询路由器状态',command}];
  else if (sampled) passed=true;
  else if (tool) console.log(last.slice(-350));
  const out=call?{tool_calls:[{index:0,id:'call_'+count,type:'function',function:{name:call[0],arguments:JSON.stringify(call[1])}}]}:{content:passed?'sample ok':'check failed'};
  const part=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'fixture-'+count,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:'mock',choices:[{index:0,delta,finish_reason}]})+'\n\n';
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end(part({role:'assistant',...out})+part({},call?'tool_calls':'stop')+'data: [DONE]\n\n');
});
http.listen(0,'127.0.0.1',()=>{
  const providers={localcheck:{api:'openai-completions',apiKeyEnv:'LOCAL_FIXTURE',baseURL:'http://127.0.0.1:'+http.address().port+'/v1',models:[{id:'mock',name:'mock'}]}};
  const overlay=[{id:'llm-pi-ai',name:'@deepseek-ai/dsh-llm-pi-ai',config:{providers}},
    {id:'agent-default-model',name:'@deepseek-ai/dsh-agent-default-model',config:{provider:'localcheck',model:'mock'}}];
  writeFileSync('/tmp/local.yml',JSON.stringify(overlay));
  const dsh=spawn('dsh',['--profile','headless','--patch','/tmp/local.yml','--permission-mode','read-only','--approval-policy','never','看看家里路由器温度和 WAN 状态'],{stdio:'inherit',timeout:30000,cwd:home+'/home/.dsh-qqbot/workspace',env:{...process.env,LOCAL_FIXTURE:'offline-test-only'}});
  dsh.on('exit', code=>{http.close(); mock.close(); process.exitCode=(passed && code===0)?0:1;});
});
