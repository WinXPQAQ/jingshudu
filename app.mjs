import {LEVELS,INK_COLORS,createGame,transformPuzzle,historyId,conflicts,finishedDigits,complete,colorCount,edit,clearColor,promoteColor,undo,influence,validateSave,choosePuzzle,puzzleId,validateSeen,canCheckpoint,setCheckpoint,restoreCheckpoint} from './core.mjs';
const $=id=>document.getElementById(id),SAVE='jingsudoku-web-v1',PREF='jingsudoku-web-preferences',HISTORY='jingsudoku-web-seen-v1';
const SWATCH_HEX=['#397158','#285999','#b5581f','#7a3f8c'];
let seen=new Set(),pendingSeen=null,historyBlocked=false;
let game,corpus,selected=-1,noteMode=false,enhanced=false,penColor=0,pendingImport=null,saveFailed=false;
const cells=[],keys=[],swatches=[];
let checkpointGame=null;
function notice(s){$('notice').textContent=s;}
function rememberGame(){if(!game)return;seen.add(historyId(game));if(historyBlocked)return;try{localStorage.setItem(HISTORY,JSON.stringify([...seen]));}catch{notice('已玩题目记录无法保存，关闭后可能重复，请导出备份。');}}
function persist(){try{localStorage.setItem(SAVE,JSON.stringify(game));saveFailed=false;$('save-status').textContent='进度已保存在这台设备';}catch{saveFailed=true;$('save-status').textContent='无法自动保存，请导出备份';notice('浏览器无法保存进度，请在「存档与备份」中导出。');}}
function render(){
 if(!game)return;
 const bad=conflicts(game),range=influence(game,selected,enhanced),n=game.values[selected]||0,done=complete(game),finished=finishedDigits(game);
 const marks=game.marks||Array(81).fill(0);
 cells.forEach((cell,i)=>{
  const value=game.values[i],mark=marks[i]||0;
  cell.className=['cell',game.givens[i]?'given':'',mark?`mark-${mark}`:'',range.has(i)?'affected':'',n&&value===n?'match':'',bad.has(i)?'conflict':'',selected===i?'selected':''].filter(Boolean).join(' ');
  cell.setAttribute('aria-pressed',String(selected===i));cell.tabIndex=selected===i||(selected<0&&i===0)?0:-1;
  const notes=Array.from({length:9},(_,j)=>j+1).filter(d=>game.notes[i]&(1<<d));
  cell.setAttribute('aria-label',`第${Math.floor(i/9)+1}行第${i%9+1}列，${value||'空格'}${game.givens[i]?'，固定数字':''}${mark?`，${INK_COLORS[mark]}标记`:''}${bad.has(i)?'，重复冲突':''}${notes.length?'，笔记 '+notes.join('、'):''}`);
  if(value){cell.textContent=value;}
  else{cell.replaceChildren();const grid=document.createElement('span');grid.className='candidate-grid';grid.setAttribute('aria-hidden','true');for(let d=1;d<=9;d++){const c=document.createElement('span');c.className='candidate'+(d===n?' emphasis':'');c.textContent=notes.includes(d)?d:'';grid.append(c);}cell.append(grid);}
 });
 keys.forEach((key,i)=>{key.classList.toggle('finished',finished.includes(i+1));key.disabled=done;key.setAttribute('aria-hidden',String(finished.includes(i+1)));key.tabIndex=finished.includes(i+1)?-1:0;});
 $('keypad').dataset.pen=String(penColor);
 swatches.forEach((sw,c)=>{sw.setAttribute('aria-pressed',String(penColor===c));sw.disabled=done;});
 const activeCount=penColor?colorCount(game,penColor):0;
 $('promote-color').hidden=!penColor;$('clear-color').hidden=!penColor;
 $('promote-color').disabled=done||!activeCount;$('clear-color').disabled=done||!activeCount;
 $('clear-color').textContent=activeCount?`清此色 (${activeCount})`:'清此色';
 $('checkpoint-controls').hidden=!canCheckpoint(game);$('set-checkpoint').hidden=!!game.checkpoint;$('set-checkpoint').disabled=done;$('restore-checkpoint').hidden=!game.checkpoint;
 $('undo').disabled=!game.history.length;$('erase').disabled=selected<0||!!game.givens[selected]||done||(!game.values[selected]&&!game.notes[selected]);$('notes').disabled=done;
 $('notes').setAttribute('aria-pressed',String(noteMode));$('enhance').setAttribute('aria-pressed',String(enhanced));
 $('level').textContent=done?'完成了，漂亮！':`当前 · ${LEVELS[game.level]}`;
 $('progress').replaceChildren(document.createTextNode(`${game.values.filter(Boolean).length} `));const suffix=document.createElement('span');suffix.textContent='/ 81';$('progress').append(suffix);
 $('hint').textContent=done?'这一局完成了。休息一下，或开始新的挑战。':noteMode?'笔记模式 · 点击数字，添加或移除候选数':penColor?`${INK_COLORS[penColor]}画笔 · 填入数字将带${INK_COLORS[penColor]}标记，便于分支回溯`:selected>=0&&game.givens[selected]?'这是题目给定数字，可以查看相同数字与笔记。':'选择空格，再点击数字填写。';
}
function enter(n){
 if(!game)return;
 if(selected<0){notice('先在棋盘上选择一个空格。');return;}
 if(game.givens[selected]){notice('题目给定数字不可修改，请选择空格。');return;}
 if(edit(game,selected,n,noteMode&&n!==0,penColor)){notice('');persist();render();if(complete(game))notice('九宫归位，这一局完成了！');}
}
function undoMove(){if(game&&undo(game)){notice('');persist();render();}}
function open(id){$(id).showModal();}
for(let i=0;i<81;i++){
 const cell=document.createElement('button');cell.type='button';cell.className='cell';cell.dataset.index=i;
 cell.addEventListener('click',()=>{selected=i;if(!saveFailed)notice('');render();});$('board').append(cell);cells.push(cell);
}
for(let n=1;n<=9;n++){const key=document.createElement('button');key.className='number-key';key.textContent=n;key.setAttribute('aria-label',`输入 ${n}`);key.onclick=()=>enter(n);$('keypad').append(key);keys.push(key);}
INK_COLORS.forEach((label,c)=>{
 const sw=document.createElement('button');sw.type='button';sw.className='color-swatch';sw.dataset.color=String(c);
 sw.style.setProperty('--swatch',SWATCH_HEX[c]);
 sw.setAttribute('aria-label',c?`${label}分支画笔`:`${label}默认画笔`);
 sw.setAttribute('aria-pressed',String(c===0));
 sw.onclick=()=>{penColor=c;if(!saveFailed)notice('');render();};
 $('color-swatches').append(sw);swatches.push(sw);
});
$('promote-color').onclick=()=>{if(!game||!penColor)return;const count=promoteColor(game,penColor);if(count){notice(`已将 ${count} 格${INK_COLORS[penColor]}标记转为确定数字（可撤销）。`);persist();render();}};
$('clear-color').onclick=()=>{if(!game||!penColor)return;const count=clearColor(game,penColor);if(count){notice(`已清除 ${count} 格${INK_COLORS[penColor]}分支填数（可撤销）。`);persist();render();}};
LEVELS.forEach((label,d)=>{const b=document.createElement('button');b.className='difficulty-option';b.dataset.level=d;const text=document.createElement('span');text.textContent=label;const dots=document.createElement('small');dots.textContent='●'.repeat(d+1)+'○'.repeat(4-d);dots.setAttribute('aria-hidden','true');b.append(text,dots);b.onclick=()=>{try{for(const id of validateSeen(JSON.parse(localStorage.getItem(HISTORY)||'[]')))seen.add(id);}catch{historyBlocked=true;}if(!corpus){notice('题库尚未加载，请联网后重试。');return;}if(historyBlocked){notice('已玩记录无法读取，请先导出备份或恢复有效记录，避免重复选题。');return;}const next=choosePuzzle(corpus,d,game?historyId(game):null,seen);if(!next){$('difficulty-dialog').close();notice('这个难度的题已全部玩过，试试其他难度吧。');return;}game=createGame(transformPuzzle(next),d,puzzleId(next));selected=-1;noteMode=false;penColor=0;notice('');persist();rememberGame();render();$('difficulty-dialog').close();};$('difficulty-options').append(b);});
$('set-checkpoint').onclick=()=>{if(!game||!canCheckpoint(game)||game.checkpoint||complete(game))return;checkpointGame=game;open('checkpoint-dialog');};
$('confirm-checkpoint').onclick=()=>{
 if(checkpointGame!==game){$('checkpoint-dialog').close();notice('当前游戏已变化，请重新建立检查点。');return;}
 if(setCheckpoint(game)){notice('检查点已建立，本局不能再更改。');persist();render();}
 checkpointGame=null;$('checkpoint-dialog').close();
};
$('restore-checkpoint').onclick=()=>{if(game&&restoreCheckpoint(game)){notice('已回到检查点，数字和备注已恢复。');persist();render();}};
$('new-game').onclick=()=>open('difficulty-dialog');$('undo').onclick=undoMove;$('erase').onclick=()=>enter(0);
$('notes').onclick=()=>{noteMode=!noteMode;render();};
$('enhance').onclick=()=>{enhanced=!enhanced;try{localStorage.setItem(PREF,JSON.stringify({enhanced}));}catch{notice('此浏览器无法记住辅助增强设置。');}render();};
$('help').onclick=$('install-info').onclick=()=>open('help-dialog');
$('backup').onclick=()=>{pendingImport=null;pendingSeen=null;$('import').value='';$('import-status').textContent='';$('confirm-import').hidden=true;open('backup-dialog');};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
$('export').onclick=()=>{if(!game)return;const blob=new Blob([JSON.stringify({...game,seen:[...seen]},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`静数独-${new Date().toISOString().slice(0,10)}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);$('import-status').textContent='已准备下载，请将文件保存到“文件”或下载目录。';};
$('import').onchange=async()=>{pendingImport=null;pendingSeen=null;$('confirm-import').hidden=true;const f=$('import').files[0];if(!f)return;try{if(f.size>4000000)throw Error('文件过大');const imported=JSON.parse(await f.text());pendingImport=validateSave(imported);pendingSeen=validateSeen(imported.seen??[]);$('import-status').textContent=`已读取：${LEVELS[pendingImport.level]}，填写 ${pendingImport.values.filter(Boolean).length}/81 格。确认后替换当前进度。`;$('confirm-import').hidden=false;}catch{$('import-status').textContent='无法读取该存档。请选择本网页版导出的有效 JSON 文件，当前进度未改变。';}};
$('confirm-import').onclick=()=>{if(!pendingImport)return;game=pendingImport;for(const id of pendingSeen??[])seen.add(id);historyBlocked=false;pendingImport=null;pendingSeen=null;selected=-1;noteMode=false;penColor=0;notice('存档已导入。');$('new-game').disabled=!corpus;persist();rememberGame();render();$('backup-dialog').close();};
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||!game||e.altKey)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undoMove();return;}
 if(e.ctrlKey||e.metaKey)return;
 if(/^[1-9]$/.test(e.key)){e.preventDefault();enter(Number(e.key));}
 else if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();enter(0);}
 else if(e.key.toLowerCase()==='n'&&!complete(game)){noteMode=!noteMode;render();}
 else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();const i=selected<0?0:selected,r=Math.floor(i/9),c=i%9;
  selected=e.key==='ArrowLeft'?r*9+Math.max(0,c-1):e.key==='ArrowRight'?r*9+Math.min(8,c+1):e.key==='ArrowUp'?Math.max(0,r-1)*9+c:Math.min(8,r+1)*9+c;render();cells[selected].focus();
 }
});
window.addEventListener('storage',e=>{if(e.key===HISTORY&&e.newValue){try{for(const id of validateSeen(JSON.parse(e.newValue)))seen.add(id);}catch{}return;}if(e.key===SAVE&&e.newValue){try{game=validateSave(JSON.parse(e.newValue));selected=-1;rememberGame();render();notice('已同步此浏览器另一个标签页的进度。');}catch{}}});
async function init(){
 $('new-game').disabled=true;
 try{seen=validateSeen(JSON.parse(localStorage.getItem(HISTORY)||'[]'));}catch{historyBlocked=true;notice('已玩记录无法读取，已暂停选新题以避免重复；当前局仍可继续。');}
 try{enhanced=JSON.parse(localStorage.getItem(PREF)||'{}').enhanced===true;const raw=localStorage.getItem(SAVE);if(raw)game=validateSave(JSON.parse(raw));}catch{notice('旧存档无法读取或存储不可用，可以重新开局或导入备份。');}
 if(game){rememberGame();render();}
 try{const response=await fetch('./puzzles.json');if(!response.ok)throw Error('题库加载失败');corpus=await response.json();if(!Array.isArray(corpus)||corpus.length!==5||!corpus.every(a=>Array.isArray(a)&&a.length&&a.every(p=>/^[0-9]{81}$/.test(p))))throw Error('题库格式错误');if(!game){const next=choosePuzzle(corpus,0,null,seen);if(!next||historyBlocked)throw Error('无法选新题');game=createGame(transformPuzzle(next),0,puzzleId(next));rememberGame();persist();}$('new-game').disabled=historyBlocked;render();}
 catch{notice('题库未能加载。请联网后刷新；已有存档仍可继续。');if(!game){$('board').setAttribute('aria-label','题库加载失败');$('undo').disabled=$('erase').disabled=$('notes').disabled=true;keys.forEach(k=>k.disabled=true);}}
 $('export').disabled=!game;
 if('serviceWorker' in navigator){
  try{await navigator.serviceWorker.register('./sw.js');const registration=await navigator.serviceWorker.ready;
   if(registration.active)$('offline-status').textContent='已可离线使用 · 下次打开继续';
   navigator.serviceWorker.addEventListener('controllerchange',()=>{$('offline-status').textContent='已可离线使用 · 下次打开继续';});
  }catch{$('offline-status').textContent='离线缓存未完成，请保持联网';}
 }else{$('offline-status').textContent='此浏览器暂不支持离线缓存';}
}
init();
