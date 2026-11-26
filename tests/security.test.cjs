const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../SecureCrossword.gs','utf8');
const base=Date.parse('2026-11-26T20:00:00Z');
const headers=['attemptId','weekId','name','studentNumber','email','lab','startIso','finishIso','elapsedMs','isCorrect','percentCorrect','elapsedDisplay','userGridString','rows','cols','weekId','pausedMs','activeMs','activeDisplay'];
let count=0;
function test(name,fn){fn();count++;console.log('PASS '+name);}
function fixture(){
 let now=base, finished=0, started=0,released=0;
 const weeks=[['weekId','releaseSendAt','submissionsCloseAt','status'],['week',new Date(base-10000),new Date(base+10000),'ACTIVE']];
 const puzzles=[['weekId','title','rows','cols','layoutJSON','solutionString','openAtISO'],['week','Test',2,3,'["CAT","#OG"]','CAT#OG','']];
 const attempts=[headers,['secret-attempt','week','Name','123','a@example.org','Lab',new Date(base-1000),'','','','','','','','','','','','']];
 const ctx={Date:class extends Date{constructor(...args){super(...args.length?args:[now]);}static now(){return now;}},console,
  sheet:name=>({getDataRange:()=>({getValues:()=>({Weeks:weeks,Puzzles:puzzles,Attempts:attempts}[name])})}),
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){released++;}})},
  json:x=>x,jsonErr:error=>({ok:false,error}),
  HtmlService:{createHtmlOutput:html=>({html,setTitle(){return this;}})},
  startAttempt_:p=>{started++;return{ok:true,attemptId:'new-id',p};},
  finishAttempt_:p=>{finished++;attempts[1][7]=new Date(now);attempts[1][8]=1000;attempts[1][10]=p.percentCorrect;attempts[1][16]=0;attempts[1][17]=1000;return{ok:true,percentCorrect:p.percentCorrect,received:p};}
 };
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return{ctx,weeks,puzzles,attempts,setTime:x=>now=x,get finished(){return finished;},get started(){return started;},get released(){return released;}};
}
const participant={weekId:'week',name:'Name',studentNumber:'123',email:'a@example.org',lab:'Lab'};
test('start returns no answer fields',()=>{let f=fixture(),r=f.ctx.secureStartAttempt_(participant);assert.equal(r.ok,true);assert(!JSON.stringify(r).includes('CAT'));assert.equal(f.started,1);});
test('future start rejected without attempt write',()=>{let f=fixture();f.setTime(base-20000);assert.throws(()=>f.ctx.secureStartAttempt_(participant),/not opened/);assert.equal(f.started,0);});
test('closed start rejected',()=>{let f=fixture();f.setTime(base+10001);assert.throws(()=>f.ctx.secureStartAttempt_(participant),/closed/);});
test('paused competition rejected',()=>{let f=fixture();f.weeks[1][3]='PAUSED';assert.throws(()=>f.ctx.secureStartAttempt_(participant),/unavailable/);});
test('missing private key never uses public fallback',()=>{let f=fixture();f.puzzles.pop();assert.throws(()=>f.ctx.secureStartAttempt_(participant),/Unknown/);});
test('inconsistent private dimensions rejected',()=>{let f=fixture();f.puzzles[1][2]=3;assert.throws(()=>f.ctx.secureStartAttempt_(participant),/dimensions/);});
test('inconsistent private solution rejected',()=>{let f=fixture();f.puzzles[1][5]='DOG#AT';assert.throws(()=>f.ctx.secureStartAttempt_(participant),/does not match/);});
test('duplicate private keys rejected',()=>{let f=fixture();f.puzzles.push([...f.puzzles[1]]);assert.throws(()=>f.ctx.secureStartAttempt_(participant),/Duplicate/);});
test('duplicate week schedules rejected',()=>{let f=fixture();f.weeks.push([...f.weeks[1]]);assert.throws(()=>f.ctx.secureStartAttempt_(participant),/Duplicate/);});
test('forged score and answer and dimensions ignored',()=>{let f=fixture();let r=f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'DOG#AT',solutionString:'DOG#AT',percentCorrect:100,rows:99,cols:99});assert.equal(r.percentCorrect,0);assert.equal(r.received.solutionString,'CAT#OG');assert.equal(r.received.rows,2);assert.equal(r.received.cols,3);assert.equal(f.released,1);});
test('correct solution scored by server',()=>{let f=fixture();assert.equal(f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'CAT#OG',percentCorrect:0}).percentCorrect,100);});
test('partial correctness scored by server',()=>{let f=fixture();assert.equal(f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'CAR#OG'}).percentCorrect,80);});
test('incomplete grid refused before grading',()=>{let f=fixture();assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'CA.#OG'}),/Complete/);assert.equal(f.finished,0);assert.equal(f.released,1);});
test('wrong grid shape refused',()=>{let f=fixture();assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'#ATDOG'}),/shape/);});
test('HTML and malformed input refused',()=>{let f=fixture();assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'<img/>'}));});
test('attempt week cannot be changed',()=>{let f=fixture();assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',weekId:'other',userGridString:'CAT#OG'}),/another/);});
test('unknown attempt cannot write results',()=>{let f=fixture();assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'unknown',userGridString:'CAT#OG'}),/Unknown/);assert.equal(f.finished,0);});
test('closed submission rejected',()=>{let f=fixture();f.setTime(base+10001);assert.throws(()=>f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'CAT#OG'}),/closed/);});
test('retry after close returns saved result and never regrades',()=>{let f=fixture();f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'DOG#AT'});f.setTime(base+10001);let r=f.ctx.secureFinishAttempt_({attemptId:'secret-attempt',userGridString:'CAT#OG'});assert.equal(r.percentCorrect,0);assert.equal(r.alreadySubmitted,true);assert.equal(f.finished,1);});
test('solution locked before and exactly at deadline',()=>{let f=fixture();assert.throws(()=>f.ctx.secureReleasedSolution_({weekId:'week'}),/after/);f.setTime(base+10000);assert.throws(()=>f.ctx.secureReleasedSolution_({weekId:'week'}),/after/);});
test('solution released strictly after deadline',()=>{let f=fixture();f.setTime(base+10001);assert.equal(f.ctx.secureReleasedSolution_({weekId:'week'}).solutionString,'CAT#OG');});
test('unknown solution request fails closed',()=>{let f=fixture();assert.throws(()=>f.ctx.secureReleasedSolution_({weekId:'other'}),/Unknown/);});
test('locked HTML contains no answer key',()=>{let f=fixture();let html=f.ctx.doGet({parameter:{action:'solution',weekId:'week'}}).html;assert(!html.includes('CAT'));assert(html.includes('after submissions close'));});
test('released HTML renders the grid',()=>{let f=fixture();f.setTime(base+10001);assert(f.ctx.doGet({parameter:{action:'solution',weekId:'week'}}).html.includes('class="block"'));});
test('draw lookup uses private key while puzzle is still open',()=>{let f=fixture();assert.equal(f.ctx.getScriptDrawSolution_({weekId:'week'}),'CAT#OG');});
test('API rejects unrecognized actions and malformed payloads',()=>{let f=fixture();for(let payload of ['null','[]','{'])assert.equal(f.ctx.doPost({parameter:{action:'startAttempt',payload}}).ok,false);assert.equal(f.ctx.doPost({parameter:{action:'fetchAllAnswers'}}).ok,false);});
test('public release API has the same deadline check',()=>{let f=fixture();let r=f.ctx.doPost({parameter:{action:'getReleasedSolution',payload:'{"weekId":"week"}'}});assert.equal(r.ok,false);assert(!JSON.stringify(r).includes('CAT'));});
console.log(count+' security checks passed.');
