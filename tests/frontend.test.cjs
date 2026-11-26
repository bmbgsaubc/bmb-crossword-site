const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../app.js','utf8');
function app(search=''){
 const elements={};
 const ctx={window:{CONFIG:{weekId:'week',api:'https://example.org/exec'},innerWidth:1000},location:{search},URLSearchParams,
  document:{addEventListener(){},getElementById:id=>elements[id]??=(id==='submission-dialog'?{showModal(){this.shown=true;}}:{style:{}})},
  console,clearTimeout(){},setTimeout(){},AbortController,performance:{now:()=>1000},localStorage:{setItem(){}}};
 ctx.CONFIG=ctx.window.CONFIG;vm.createContext(ctx);vm.runInContext(source,ctx);return{ctx,elements};
}
(async()=>{
 let f=app(),p=f.ctx.validatePuzzle({layout:['CAT','#OG'],solution:'CAT#OG',solutionString:'CAT#OG'});
 assert.equal(p.layout.join(''),'...#..');assert.equal(p.solutionString,undefined);assert.equal(p.solution,undefined);
 p=f.ctx.validatePuzzle({layout:['...','#..']});assert.equal(p.rows,2);assert.equal(p.cols,3);assert.equal(p.solutionString,undefined);
 f=app('?practice=closed');assert.equal(f.ctx.validatePuzzle({layout:['CAT','#OG']}).solutionString,'CAT#OG');
 assert.equal(f.ctx.validatePuzzle({layout:['...','#..']}).solutionString,undefined);
 f=app();vm.runInContext(`puzzle={rows:2,cols:3,layout:['...','#..']};attemptId='secret';msElapsed=1000;
 isGridFullyFilled=()=>true;readGridString=()=>'CAT#OG';stopTimer=()=>{};updateSubmitState=()=>{};saveProgress=()=>{};
 post=async(action,payload)=>{window.sent={action,payload};return{ok:true,percentCorrect:55,elapsedMs:1000};};`,f.ctx);
 await f.ctx.submitFlow();assert.equal(f.ctx.window.sent.action,'finishAttempt');
 assert.equal(f.ctx.window.sent.payload.userGridString,'CAT#OG');assert(!('solutionString' in f.ctx.window.sent.payload));assert(!('percentCorrect' in f.ctx.window.sent.payload));
 assert.equal(f.elements['submission-score'].textContent,'55%');assert.equal(f.elements['submission-dialog'].shown,true);
 console.log('PASS: masked/legacy loading, closed practice answers, submission payload, and server-provided score display.');
})().catch(e=>{console.error(e);process.exitCode=1;});
