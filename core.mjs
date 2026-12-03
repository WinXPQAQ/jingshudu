export const LEVELS=['难','很难','非常难','超级难','无敌难'];
export const INK_COLORS=['墨绿','靛蓝','赭橙','梅紫'];
export const peers=Array.from({length:81},(_,i)=>Array.from({length:81},(_,j)=>j).filter(j=>i!==j&&(Math.floor(i/9)===Math.floor(j/9)||i%9===j%9||(Math.floor(i/27)===Math.floor(j/27)&&Math.floor(i%9/3)===Math.floor(j%9/3)))));
function shuffled(list,rng){const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function transformPuzzle(puzzle,rng=Math.random){
 const transpose=rng()<0.5;
 const rows=shuffled([0,1,2],rng).flatMap(b=>shuffled([0,1,2],rng).map(k=>b*3+k));
 const cols=shuffled([0,1,2],rng).flatMap(s=>shuffled([0,1,2],rng).map(k=>s*3+k));
 const digits=[0,...shuffled([1,2,3,4,5,6,7,8,9],rng)];
 let out='';
 for(let r=0;r<9;r++)for(let c=0;c<9;c++){const sr=rows[r],sc=cols[c],src=transpose?sc*9+sr:sr*9+sc;out+=digits[Number(puzzle[src])];}
 return out;
}
function snapshot(g){return {values:[...g.values],notes:[...g.notes],marks:[...(g.marks||Array(81).fill(0))]};}
function pushHistory(g){g.history.push(snapshot(g));if(g.history.length>300)g.history.shift();}
export function createGame(puzzle,level,sourceId){const g={version:1,level,givens:[...puzzle].map(Number),values:[...puzzle].map(Number),notes:Array(81).fill(0),marks:Array(81).fill(0),history:[]};if(sourceId!==undefined)g.sourceId=sourceId;return g;}
export function historyId(g){return g.sourceId??puzzleId(g.givens.join(''));}
export function conflicts(g){return new Set(g.values.flatMap((v,i)=>v&&peers[i].some(j=>g.values[j]===v)?[i]:[]));}
export function finishedDigits(g){const bad=conflicts(g);return Array.from({length:9},(_,i)=>i+1).filter(n=>g.values.filter(v=>v===n).length===9&&!g.values.some((v,i)=>v===n&&bad.has(i)));}
export function complete(g){return g.values.every(Boolean)&&conflicts(g).size===0;}
export function colorCount(g,color){if(!Number.isInteger(color)||color<1||color>=INK_COLORS.length||!g.marks)return 0;let n=0;for(let i=0;i<81;i++)if(!g.givens[i]&&g.values[i]&&g.marks[i]===color)n++;return n;}
export function edit(g,i,n,note=false,color=0){
 if(!Number.isInteger(i)||i<0||i>80||!Number.isInteger(n)||n<0||n>9||g.givens[i]||complete(g))return false;
 if(!g.marks)g.marks=Array(81).fill(0);
 const c=Number.isInteger(color)&&color>=0&&color<INK_COLORS.length?color:0;
 if(note&&n&&g.values[i])return false;
 if(n===0&&!g.values[i]&&!g.notes[i])return false;
 if(!note&&n&&g.values[i]===n&&g.marks[i]===c)return false;
 pushHistory(g);
 if(note&&n)g.notes[i]^=1<<n;
 else{g.values[i]=n;g.notes[i]=0;g.marks[i]=n?c:0;if(n)for(const j of peers[i])g.notes[j]&=~(1<<n);}
 return true;
}
export function clearColor(g,color){
 if(!Number.isInteger(color)||color<1||color>=INK_COLORS.length||complete(g)||!g.marks)return 0;
 const targets=[];for(let i=0;i<81;i++)if(!g.givens[i]&&g.values[i]&&g.marks[i]===color)targets.push(i);
 if(!targets.length)return 0;
 pushHistory(g);
 for(const i of targets){g.values[i]=0;g.marks[i]=0;}
 return targets.length;
}
export function promoteColor(g,color){
 if(!Number.isInteger(color)||color<1||color>=INK_COLORS.length||complete(g)||!g.marks)return 0;
 const targets=[];for(let i=0;i<81;i++)if(!g.givens[i]&&g.values[i]&&g.marks[i]===color)targets.push(i);
 if(!targets.length)return 0;
 pushHistory(g);
 for(const i of targets)g.marks[i]=0;
 return targets.length;
}
export function canCheckpoint(g){return g.level===3||g.level===4;}
export function setCheckpoint(g){if(!canCheckpoint(g)||g.checkpoint||complete(g))return false;g.checkpoint=snapshot(g);return true;}
export function restoreCheckpoint(g){if(!canCheckpoint(g)||!g.checkpoint)return false;pushHistory(g);g.values=[...g.checkpoint.values];g.notes=[...g.checkpoint.notes];g.marks=[...(g.checkpoint.marks||Array(81).fill(0))];return true;}
export function undo(g){const s=g.history.pop();if(!s)return false;g.values=s.values;g.notes=s.notes;g.marks=s.marks?[...s.marks]:Array(81).fill(0);return true;}
export function influence(g,selected,enhanced){if(selected<0||selected>80)return new Set();const n=g.values[selected];const sources=enhanced&&n?g.values.flatMap((v,i)=>v===n?[i]:[]):[selected];return new Set(sources.flatMap(i=>[i,...peers[i]]));}
export function validateSave(data){
 if(!data||data.version!==1||!Number.isInteger(data.level)||data.level<0||data.level>4)throw Error('存档版本或难度不正确');
 const array=(a,max)=>Array.isArray(a)&&a.length===81&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=max);
 if(!array(data.givens,9)||data.givens.filter(Boolean).length<17||conflicts({values:data.givens}).size)throw Error('题目数据不正确');
 const validMarks=s=>s.marks===undefined||(array(s.marks,INK_COLORS.length-1)&&s.marks.every((m,i)=>!m||(!data.givens[i]&&s.values[i])));
 const validState=s=>s&&array(s.values,9)&&array(s.notes,1022)&&s.notes.every((n,i)=>(n&1)===0&&(!s.values[i]||n===0))&&data.givens.every((n,i)=>!n||s.values[i]===n)&&validMarks(s);
 if(!validState(data)||!Array.isArray(data.history)||data.history.length>300||!data.history.every(validState))throw Error('游戏进度数据不正确');
 if(data.checkpoint!==undefined&&(!canCheckpoint(data)||!validState(data.checkpoint)))throw Error('检查点数据不正确');
 if(data.sourceId!==undefined&&(typeof data.sourceId!=='string'||!/^[0-9a-f]{16}$/.test(data.sourceId)))throw Error('题目来源标识不正确');
 const normState=s=>({values:[...s.values],notes:[...s.notes],marks:s.marks?[...s.marks]:Array(81).fill(0)});
 return {...(data.sourceId===undefined?{}:{sourceId:data.sourceId}),...(data.checkpoint===undefined?{}:{checkpoint:normState(data.checkpoint)}),version:1,level:data.level,givens:[...data.givens],...normState(data),history:data.history.map(normState)};
}
// Stable 64-bit identifier, with collisions checked for every bundled puzzle.
export function puzzleId(puzzle){let a=2166136261,b=2246822507;for(let i=0;i<puzzle.length;i++){const c=puzzle.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,3266489909);}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
export function validateSeen(ids){if(!Array.isArray(ids)||ids.length>100000||!ids.every(id=>typeof id==='string'&&/^[0-9a-f]{16}$/.test(id)))throw Error('已玩题目记录格式不正确');return new Set(ids);}
export function choosePuzzle(corpus,level,current,seen=new Set()){
 const currentId=typeof current==='string'?(/^[0-9a-f]{16}$/.test(current)?current:puzzleId(current)):null;
 const pool=corpus[level].filter(p=>{const id=puzzleId(p);return p!==current&&id!==currentId&&!seen.has(id);});
 return pool.length?pool[Math.floor(Math.random()*pool.length)]:null;
}
