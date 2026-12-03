import {firebaseConfig} from './firebase-config.js';
import {cleanName,makeCode,makeRoom,play,viewRoom} from './sync.mjs';
import {CARD_NAMES} from './card-map.js';
import {CARD_ART} from './art-map.js';
import {CARD_GRIDS} from './grid-map.js';
const $=id=>document.getElementById(id), eng=globalThis.OnitamaEngine;
const ROOT='familyGames/langschwert/rooms';
const SESSION_KEY='langschwert_multiplayer_v1',NAME_KEY='langschwert_name_v1',SOUND_KEY='langschwert_audio_v1';
let db=null,uid=null,ref=null,runTransaction=null,get=null,onValue=null,unsubscribe=null;
let session=null,mode=null,game=null,players={blue:{name:'Blue School'},red:{name:'Red School'}},ready=false,viewSide='blue',selectedCard=null,selectedFrom=null,pending=false,oldVersion=null,animationKey='',activeRoom=null;
let aiSide='red',aiLevel='swordsman',aiTimer=null,cardFlight=null,lastRenderedView='blue',resultShownFor=null,transitionLock=false;
let onlineSession=null;try{onlineSession=JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{}
$('playerName').value=localStorage.getItem(NAME_KEY)||'';
$('roomInput').value=new URLSearchParams(location.search).get('room')?.toUpperCase()||'';
$('soundCheck').checked=localStorage.getItem(SOUND_KEY)!=='off';
$('autoFlip').checked=localStorage.getItem('langschwert_autoflip')!=='off';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function cue(type){if(!$('soundCheck').checked)return;try{const a=new Audio('assets/'+type+'.wav');a.volume=.33;void a.play().catch(()=>{});}catch{}}
function showError(id,text){$(id).textContent=text;$(id).classList.toggle('hidden',!text)}
function roomRef(code){return ref(db,`${ROOT}/${code}`)}
function setScreens(inGame){$('lobby').classList.toggle('hidden',inGame);$('arena').classList.toggle('hidden',!inGame);document.body.classList.toggle('playing',inGame);if(!inGame){$('gameMenuPanel').classList.add('hidden');$('gameMenuBtn').setAttribute('aria-expanded','false');}}
function hydrate(g){return {...g,board:Array.from({length:25},(_,i)=>g.board?.[i]??null),hands:{blue:[...g.hands.blue],red:[...g.hands.red]},history:Array.isArray(g.history)?g.history:[],lastMove:g.lastMove||null}}
// Explicit card slots. No generic "first matching card" selection is used.
function techniqueNode(side,cardIndex){
 const upper=viewSide==='blue'?'red':'blue';
 const hand=side===upper?$('opponentCards'):$('myCards');
 return hand?.children[cardIndex]||null;
}
function exchangeSlotNode(recipient){
 const upper=viewSide==='blue'?'red':'blue';
 return recipient===upper?$('exchangeTopCard'):$('exchangeCard');
}
function exchangeCardNode(recipient){
 return exchangeSlotNode(recipient)?.querySelector('.illuminated-card')||null;
}
function motionSample(node){
 if(!node)return null;
 const r=node.getBoundingClientRect();
 return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},html:node.outerHTML,
         rotation:node.closest('.top-cards')?180:0};
}
function measureCardMotion(action,g){
 if(!g||!['move','pass'].includes(action.type))return null;
 const actor=g.turn,recipient=actor==='blue'?'red':'blue',index=action.cardIndex;
 const played=g.hands[actor][index],recycled=g.sideCard;
 const playing=techniqueNode(actor,index);
 const incoming=exchangeCardNode(actor);
 if(!playing||!incoming)throw Error('Could not locate the exact card exchange sources');
 return {actor,recipient,ci:index,played,recycled,playedFrom:motionSample(playing),exchangeFrom:motionSample(incoming)};
}
function measureRemoteCardMotion(g,newGame){
 if(!g||!newGame||newGame.version===g.version||!(newGame.lastMove?.pass||Number.isInteger(newGame.lastMove?.from)))return null;
 const lm=newGame.lastMove,actor=lm.color,ci=g.hands[actor].indexOf(lm.card);
 if(ci<0)return null;
 return measureCardMotion({type:'move',cardIndex:ci},g);
}

// Expose a read-only audit trace of completed flights for QA and regressions.
const ANIMATION_DURATION=1540;
window.langschwertFlightAudit=[];
function flyingCard(source,target,metadata,delay=0,duration=ANIMATION_DURATION){
 if(!source||!target)return Promise.resolve();
 const r=source.rect,dst=target.getBoundingClientRect();
 if(!r.width||!dst.width)return Promise.resolve();
 const ghost=document.createElement('div');ghost.className='flying-technique';
 ghost.dataset.flight=metadata.flight;
 ghost.dataset.actor=metadata.actor;
 ghost.dataset.recipient=metadata.recipient;
 ghost.dataset.cardIndex=String(metadata.ci);
 ghost.style.left=r.x+'px';ghost.style.top=r.y+'px';
 ghost.style.width=r.width+'px';ghost.style.height=r.height+'px';
 ghost.innerHTML=source.html;
 const face=ghost.firstElementChild;
 if(face){face.style.width='100%';face.style.height='100%';face.style.margin='0';
   face.style.transform=`rotate(${source.rotation}deg)`;face.style.transformOrigin='center center';}
 document.body.appendChild(ghost);
 const dx=dst.x-r.x,dy=dst.y-r.y,scale=dst.width/r.width;
 const destinationRotation=target.closest('.top-cards')?180:0;
 const lift=Math.max(25,Math.min(65,Math.abs(dy)*.14+26));
 const frames=[
  {transform:'translate(0px,0px) scale(1)',opacity:1,offset:0},
  {transform:`translate(${dx*.28}px,${dy*.22-lift}px) scale(${1+(scale-1)*.19})`,opacity:1,offset:.25},
  {transform:`translate(${dx*.77}px,${dy*.75-lift*.35}px) scale(${1+(scale-1)*.75})`,opacity:1,offset:.75},
  {transform:`translate(${dx}px,${dy}px) scale(${scale})`,opacity:1,offset:1}
 ];
 const trace={...metadata,source:{...r},target:{x:dst.x,y:dst.y,width:dst.width,height:dst.height},
   destinationId:target.id||target.parentElement?.id||'',startedAt:Date.now()};
 window.langschwertFlightAudit.push(trace);
 const run=ghost.animate(frames,{duration,delay,easing:'cubic-bezier(.3,.65,.2,1)',fill:'forwards'});
 if(face&&source.rotation!==destinationRotation){face.animate(
   [{transform:`rotate(${source.rotation}deg)`},{transform:`rotate(${destinationRotation}deg)`}],
   {duration,delay,easing:'ease-in-out',fill:'forwards'});
 }
 return run.finished.catch(()=>{}).then(()=>{trace.completedAt=Date.now();ghost.remove();});
}
async function animateCardMotion(m){
 if(!m)return;
 // The played card always belongs to the OPPONENT'S reserved third slot.
 // The original exchange card always fills the ACTOR'S exact vacated card index.
 const playedTarget=exchangeSlotNode(m.recipient);
 const returnedTarget=techniqueNode(m.actor,m.ci);
 if(!playedTarget||!returnedTarget)throw Error('Exact card exchange destinations are missing');
 const revealPlayed=playedTarget.querySelector('.illuminated-card');
 const targets=[revealPlayed,returnedTarget].filter(Boolean);
 targets.forEach(el=>el.style.visibility='hidden');
 try{
  await Promise.all([
   flyingCard(m.playedFrom,playedTarget,{flight:'played-to-recipient-third',actor:m.actor,
     recipient:m.recipient,ci:m.ci,card:m.played},0,ANIMATION_DURATION),
   flyingCard(m.exchangeFrom,returnedTarget,{flight:'exchange-to-actor-hand',actor:m.actor,
     recipient:m.actor,ci:m.ci,card:m.recycled},220,ANIMATION_DURATION)
  ]);
 }finally{targets.forEach(el=>{if(el.isConnected)el.style.visibility='';});}
}
function exchangeRecipient(g){if(g?.lastMove?.color&&(g.lastMove.pass||Number.isInteger(g.lastMove.from)))return g.lastMove.color==='blue'?'red':'blue';return g.turn;}
function startLocal(){cleanup();$('gameMenuPanel').classList.add('hidden');if(aiTimer){clearTimeout(aiTimer);aiTimer=null;}mode='local';session=null;ready=true;game=eng.newGame();viewSide=$('autoFlip').checked?game.turn:'blue';players={blue:{name:'Blue School'},red:{name:'Red School'}};selectedCard=null;selectedFrom=null;animationKey='';oldVersion=null;resultShownFor=null;setScreens(true);render();}
function startSingle(){cleanup();$('gameMenuPanel').classList.add('hidden');if(aiTimer){clearTimeout(aiTimer);aiTimer=null;}mode='single';session=null;ready=true;game=eng.newGame();viewSide=$('aiSide').value==='red'?'red':'blue';aiSide=viewSide==='red'?'blue':'red';aiLevel=$('aiLevel').value;players={blue:{name:viewSide==='blue'?'You':'Castle Swordsman'},red:{name:viewSide==='red'?'You':'Castle Swordsman'}};selectedCard=null;selectedFrom=null;animationKey='';oldVersion=null;resultShownFor=null;setScreens(true);render();scheduleAI();}
function aiChoices(g,color){const moves=[];for(let from=0;from<25;from++)if(g.board[from]?.color===color)for(let ci=0;ci<2;ci++)for(const to of eng.legalMoves(g,color,ci,from))moves.push({type:'move',from,to,cardIndex:ci,version:g.version});return moves;}
function evalState(g,side){if(g.status==='finished')return g.winner===side?100000:-100000;let v=0;const enemy=side==='blue'?'red':'blue';for(let i=0;i<25;i++){const p=g.board[i];if(!p)continue;const sign=p.color===side?1:-1;v+=sign*(p.master?800:110);if(p.master){const goal=p.color==='blue'?2:22;const md=Math.abs(i%5-goal%5)+Math.abs(Math.floor(i/5)-Math.floor(goal/5));v+=sign*(25-md*4);}else{v+=sign*(8-Math.abs((i%5)-2)*2);}}v+=eng.anyMove(g,side)?4:-6;v-=eng.anyMove(g,enemy)?4:0;return v;}
function simMove(g,color,move){const copy=hydrate(g);eng.perform(copy,color,{...move,version:copy.version});return copy;}
function chooseAI(g,color,level){const opts=aiChoices(g,color);if(!opts.length)return null;if(level==='apprentice')return opts[Math.floor(Math.random()*opts.length)];const enemy=color==='blue'?'red':'blue';let best=-Infinity,choices=[];for(const move of opts){const next=simMove(g,color,move);let score=evalState(next,color);if(level==='master'&&next.status==='playing'){const responses=aiChoices(next,enemy);if(responses.length){let worst=Infinity;for(const r of responses){const position=simMove(next,enemy,r);worst=Math.min(worst,evalState(position,color));}score=0.4*score+0.6*worst;}}score+=Math.random()*(level==='master'?2:18);if(score>best+0.01){best=score;choices=[move];}else if(Math.abs(score-best)<0.01)choices.push(move);}return choices[Math.floor(Math.random()*choices.length)];}
function scheduleAI(){if(mode!=='single'||!ready||game?.status!=='playing'||game.turn!==aiSide||pending||aiTimer)return;aiTimer=setTimeout(()=>{aiTimer=null;if(mode!=='single'||pending||game?.status!=='playing'||game.turn!==aiSide)return;const action=chooseAI(game,aiSide,aiLevel);void doAction(action||{type:'pass',cardIndex:0,version:game.version});},640);}
function openMenu(which){$('singleOptions').classList.toggle('hidden',which!=='single');$('multiOptions').classList.toggle('hidden',which!=='multi');$('singleMenuBtn').setAttribute('aria-expanded',String(which==='single'));$('multiMenuBtn').setAttribute('aria-expanded',String(which==='multi'));}
$('splash').classList.add('hidden');
$('enterHallBtn').onclick=()=>$('splash').classList.add('hidden');
$('singleMenuBtn').onclick=()=>{ $('settingsPanel').classList.add('hidden');openMenu($('singleOptions').classList.contains('hidden')?'single':null); };
$('multiMenuBtn').onclick=()=>{ $('settingsPanel').classList.add('hidden');openMenu($('multiOptions').classList.contains('hidden')?'multi':null); };
$('settingsBtn').onclick=()=>{openMenu(null);$('settingsPanel').classList.toggle('hidden');};
$('checkUpdateBtn').onclick=async()=>{
  const status=$('updateState');
  status.textContent='Checking for an updated version…';
  if(!('serviceWorker' in navigator)){status.textContent='Open the hosted app in Chrome to check for updates.';return;}
  try{
    const reg=await navigator.serviceWorker.getRegistration();
    if(reg)await reg.update();
    // A reload checks the latest page and assets using the network-first app shell.
    status.textContent='Refreshing to the latest published version…';
    location.reload();
  }catch(err){status.textContent='Update check failed. Check your internet connection.';}
};
for(const b of document.querySelectorAll('[data-close-menu]'))b.onclick=()=>{openMenu(null);$('settingsPanel').classList.add('hidden');};
$('menuSound').checked=$('soundCheck').checked;
$('menuSound').onchange=()=>{ $('soundCheck').checked=$('menuSound').checked;localStorage.setItem(SOUND_KEY,$('soundCheck').checked?'on':'off'); };
$('singleBtn').onclick=startSingle;
$('autoFlip').onchange=()=>localStorage.setItem('langschwert_autoflip',$('autoFlip').checked?'on':'off');
if(sessionStorage.getItem('langschwert_entered')==='yes')$('splash').classList.add('hidden');
function cleanup(){transitionLock=false;if(unsubscribe){unsubscribe();unsubscribe=null;}if(aiTimer){clearTimeout(aiTimer);aiTimer=null;}}
function resetGameState(g){game=hydrate(g);selectedFrom=null;selectedCard=null;oldVersion=null;animationKey='';resultShownFor=null;render();}
function sourceSprite(p,view){return `assets/sprites/heraldic_${p.color}_${p.master?'master':'student'}_${view}_idle.png`}
const SIZE={student:'20.6%',master:'23.1%'},OFFSET={rear:{student:'-67%',master:'-67.8%'},front:{student:'-64.4%',master:'-65%'}};
function displayXY(i){const x=i%5,y=Math.floor(i/5);return viewSide==='blue'?{x,y}:{x:4-x,y:4-y}}
function boardIndex(x,y){return viewSide==='blue'?y*5+x:(4-y)*5+(4-x)}
function point(i){const {x,y}=displayXY(i);return {x,y,left:(6.4+(x+.5)*87/5),top:(6.45+(y+.5)*86.8/5)}}
function visualDepth(i,p,state='idle'){const row=displayXY(i).y;return 100+row*20+(p.master?2:0)+(state==='lifted'?3:0)}
function cardDef(name){return eng.CARDS.find(c=>c.name===name)}
function techniqueHTML(name,ci,side,canPlay=false,compact=false){
 const def=cardDef(name),label=CARD_NAMES[name],art=CARD_ART[label],grid=CARD_GRIDS[label];let dots='';
 if(!def||!art||!grid)throw Error('Unknown manuscript card/grid: '+name);
 // Render exact legal destinations from the Onitama engine. NO dots are contained in the card image.
 const moves=new Set(def.moves.map(([x,y])=>`${x+2}:${y+2}`));
 for(let y=0;y<5;y++)for(let x=0;x<5;x++)dots+=`<span class="dot ${x===2&&y===2?'centre':moves.has(`${x}:${y}`)?'mark':''}"></span>`;
 const selected=selectedCard?.side===side&&selectedCard.ci===ci;
 const family=({Ochs:'guard',Pflug:'guard',Alber:'guard','Vom Tag':'guard',Nebenhut:'guard',Eisenport:'ward',Wechsel:'ward',Schrankhut:'ward',Kron:'ward',Langort:'ward',Schlüssel:'ward',Zornhau:'strike',Zwerchhau:'strike',Krumphau:'strike',Schielhau:'strike',Scheitelhau:'strike'})[label]||'ward';
 const inner=`<img class="manuscript-art" src="${art}" alt="" aria-hidden="true"><h3 class="sr-only">${esc(label)}</h3><div class="manuscript-diagram" aria-hidden="true"><div class="dots">${dots}</div></div>`;
 const gridStyle=`--grid-x:${grid.x}%;--grid-y:${grid.y}%;--grid-w:${grid.w}%;--grid-h:${grid.h}%`;
 const klass=`technique illuminated-card ${family}${compact?' side-tech':''}${selected?' active':''}`;
 if(compact)return `<div class="${klass}" style="${gridStyle}" data-name="${esc(name)}" aria-label="${esc(label)}">${inner}</div>`;
 return canPlay?`<button type="button" class="${klass}" style="${gridStyle}" data-card="${ci}" data-side="${side}" data-name="${esc(name)}" aria-label="${esc(label)}" aria-pressed="${selected}">${inner}</button>`:`<div class="${klass} ${side!==viewSide?'opponent':''}" style="${gridStyle}" data-name="${esc(name)}" aria-label="${esc(label)}">${inner}</div>`;
}
function allowed(){if(!ready||pending||!game||game.status!=='playing'||selectedFrom===null||!selectedCard)return[];
 const color=game.turn;return eng.legalMoves(game,color,selectedCard.ci,selectedFrom);
}
function hasAny(){if(!game)return false;return eng.anyMove(game,game.turn)}
function selectCard(color,ci){if(transitionLock||pending||!ready||game?.status!=='playing'||game.turn!==color||(mode==='single'&&color===aiSide))return;selectedCard={side:color,ci};selectedFrom=null;cue('card');render();}
function selectSquare(i){if(transitionLock||pending||!ready||game?.status!=='playing'||(mode==='single'&&game.turn===aiSide))return;const p=game.board[i];
 if(selectedFrom!==null && selectedCard && allowed().includes(i)){void doAction({type:'move',from:selectedFrom,to:i,cardIndex:selectedCard.ci,version:game.version});return;}
 if(p?.color===game.turn){selectedFrom=i;if(!selectedCard||selectedCard.side!==game.turn)selectedCard={side:game.turn,ci:0};cue('select');render();return;}
 selectedFrom=null;render();}
function makeFigure(i,p){const view=p.color===viewSide?'rear':'front',role=p.master?'master':'student',q=point(i),el=document.createElement('div');el.className=`figure ${role} ${view}`;el.dataset.i=i;el.style.setProperty('--left',q.left+'%');el.style.setProperty('--top',q.top+'%');el.style.setProperty('--figsize',SIZE[role]);el.style.setProperty('--offsetY',OFFSET[view][role]);el.style.zIndex=visualDepth(i,p,selectedFrom===i?'lifted':'idle');
 const img=new Image();img.alt='';img.draggable=false;img.src=sourceSprite(p,view);el.appendChild(img);if(selectedFrom===i)el.classList.add('lifted');return el;}
function boardRender(){const shell=$('squareLayer'),layer=$('pieceLayer');shell.dataset.turn=game.turn;shell.innerHTML='';layer.innerHTML='';const targets=new Set(allowed());
 for(let y=0;y<5;y++)for(let x=0;x<5;x++){const i=boardIndex(x,y),btn=document.createElement('button');btn.className=['sq',selectedFrom===i?'from':'',targets.has(i)?'legal':'',game.lastMove?.to===i?'last':''].join(' ');btn.setAttribute('aria-label',`Square ${x+1}, ${y+1}${game.board[i]?' '+game.board[i].color+' '+(game.board[i].master?'king':'retainer'):''}`);btn.onclick=()=>selectSquare(i);shell.appendChild(btn);}
 for(let i=0;i<25;i++){const p=game.board[i];if(p)layer.appendChild(makeFigure(i,p));}
 // Only occupied legal capture destinations get a small visible repeat of the SAME emblem.
 // Keep the main heraldic marker underneath the captured figure, preserving its appearance.
 for(const i of targets){
   const target=game.board[i];
   if(!target||target.color===game.turn)continue;
   const pos=point(i),mark=document.createElement('span');
   mark.className='capture-emblem-peek '+game.turn;
   mark.setAttribute('aria-hidden','true');
   mark.style.left=(pos.left+5.4)+'%';
   mark.style.top=(pos.top+5.2)+'%';
   mark.style.zIndex=String(visualDepth(i,target)+5);
   layer.appendChild(mark);
 }
 // Animate just the newly received move, preserving nearest-row visual precedence.
 const m=game.lastMove;const key=`${mode}:${session?.code||'local'}:${game.version}`;
 if(m&&Number.isInteger(m.from)&&Number.isInteger(m.to)&&key!==animationKey){animationKey=key;const moved=layer.querySelector(`[data-i="${m.to}"]`);if(moved){const a=point(m.from),b=point(m.to),nearer=Math.max(a.y,b.y);moved.style.zIndex=String(100+nearer*20+(game.board[m.to]?.master?2:0)+4);moved.classList.add('moving');moved.style.transition='none';moved.style.setProperty('--left',a.left+'%');moved.style.setProperty('--top',a.top+'%');void moved.offsetWidth;moved.style.transition='left 540ms cubic-bezier(.3,.7,.2,1),top 540ms cubic-bezier(.3,.7,.2,1)';requestAnimationFrame(()=>{moved.style.setProperty('--left',b.left+'%');moved.style.setProperty('--top',b.top+'%');});setTimeout(()=>{if(!moved.isConnected)return;moved.classList.remove('moving');moved.classList.add('settling');moved.style.zIndex=String(visualDepth(m.to,game.board[m.to]));setTimeout(()=>moved.classList.remove('settling'),260)},555);}}
}
function render(){setScreens(true);if(!game)return;const turn=game.turn,other=turn==='blue'?'red':'blue';
 $('roomTag').textContent=mode==='local'?'PASS & PLAY · TWO SCHOOLS':mode==='single'?`SINGLE PLAYER · ${aiLevel.toUpperCase()}`:`PRIVATE HALL · ${session.code}`;
 $('copyBtn').classList.toggle('hidden',mode!=='online');$('flipBtn').classList.toggle('hidden',mode!=='local');$('autoFlipWrap').classList.toggle('hidden',mode!=='local');$('waiting').classList.toggle('hidden',ready);$('gameplay').classList.toggle('hidden',!ready);
 $('waitingCode').textContent=session?.code||'';
 const mine=mode==='local'||(mode==='single'?game.turn===viewSide:session?.side===game.turn);
 $('turnText').textContent=!ready?'Waiting for a challenger':game.status==='finished'?`${game.winner?.toUpperCase()} SCHOOL VICTORIOUS`:`${turn.toUpperCase()} SCHOOL TO MOVE`;
 $('turnDetail').textContent=!ready?'Share the room code':game.status==='finished'?'Capture the opposing King or take the Crown square.':mine?'Select a technique, a swordsman and a highlighted destination.':mode==='single'?'The castle swordsman is considering a move…':'Waiting for opponent — moves update automatically.';
 if(!ready){$('resultPanel').classList.add('hidden');return;}
 // Fixed perspective: blue below unless online player is red. In local mode allow rotation manually from the room menu.
 const upper=viewSide==='blue'?'red':'blue',lower=viewSide;
 function cardsFor(color,container){const canPlay=game.turn===color&&game.status==='playing'&&mine;$(container).innerHTML=game.hands[color].map((name,ci)=>techniqueHTML(name,ci,color,canPlay)).join('');$(container).querySelectorAll('button[data-card]').forEach(btn=>btn.onclick=()=>selectCard(color,Number(btn.dataset.card)));}
 cardsFor(upper,'opponentCards');cardsFor(lower,'myCards');
 const topNext=exchangeRecipient(game)===upper;
 $('exchangeTop').classList.remove('hidden');
 $('exchangeBottom').classList.remove('hidden');
 $('exchangeTopCard').innerHTML=topNext?techniqueHTML(game.sideCard,0,'neutral',false,true):'<div class="exchange-empty" aria-label="Reserved exchange slot">✦</div>';
 $('exchangeCard').innerHTML=!topNext?techniqueHTML(game.sideCard,0,'neutral',false,true):'<div class="exchange-empty" aria-label="Reserved exchange slot">✦</div>';
 boardRender();requestAnimationFrame(fitBoard);renderResult();$('passBtn').classList.toggle('hidden',game.status!=='playing'||!mine||hasAny());$('resignBtn').classList.toggle('hidden',game.status!=='playing');$('rematchBtn').classList.toggle('hidden',game.status!=='finished'||(mode==='online'&&session.side!=='blue'));
 $('hint').textContent=game.status==='finished'?'Bout finished. Start a new bout to play again.':!mine?'Waiting for the other school.':selectedFrom!==null?`Choose a highlighted square (${allowed().length} legal destinations) or switch techniques.`:`Choose a ${turn} technique, then select a ${turn} piece.`;
 const lm=game.lastMove;$('lastMove').textContent=lm?.resigned?'A school conceded the bout.':lm?.pass?`${lm.color.toUpperCase()} exchanged ${CARD_NAMES[lm.card]||lm.card} without moving.`:lm?`${lm.color.toUpperCase()} used ${CARD_NAMES[lm.card]||lm.card}${lm.captured?' and captured a piece':''}.`:'';
}

function fitBoard(){
 if(!$('arena')||$('arena').classList.contains('hidden')||$('gameplay').classList.contains('hidden'))return;
 const shell=$('boardShell');
 const width=Math.min((window.visualViewport?.width||window.innerWidth)-4,shell.parentElement.clientWidth-2,620);
 shell.style.setProperty('--game-board-size',Math.max(250,width)+'px');
}
window.addEventListener('resize',()=>requestAnimationFrame(fitBoard));
window.visualViewport?.addEventListener('resize',()=>requestAnimationFrame(fitBoard));

function renderResult(){const panel=$('resultPanel');if(!game||game.status!=='finished'){panel.classList.add('hidden');resultShownFor=null;return;}const winner=game.winner||'blue',lm=game.lastMove||{};let reason='Victory by Defeat';if(lm.resigned)reason='Victory by Concession';else if(Number.isInteger(lm.to)&&game.board[lm.to]?.master&&lm.to===(winner==='blue'?2:22))reason='Victory by Throne';else if(lm.captured)reason='Victory by Crown';$('resultHeading').textContent=reason;$('resultWinner').textContent=`${winner.toUpperCase()} SCHOOL PREVAILS`;$('resultDetail').textContent=reason==='Victory by Throne'?'The King has claimed the opposing Crown square.':reason==='Victory by Crown'?'The opposing King has been captured.':reason==='Victory by Concession'?'The opposing school conceded the bout.':'The bout is over.';$('resultSeal').className='result-seal '+winner;panel.classList.remove('hidden');if(resultShownFor!==game.version){resultShownFor=game.version;cue('victory');}}
$('resultClose').onclick=()=>$('resultPanel').classList.add('hidden');
$('resultMenu').onclick=()=>{$('resultPanel').classList.add('hidden');cleanup();mode=null;setScreens(false);};
$('resultNew').onclick=()=>{ $('gameMenuPanel').classList.add('hidden');if(mode==='online'){showError('gameError','Return to the Hall menu to create or join a new online room.');$('resultPanel').classList.add('hidden');return;}game=eng.newGame();selectedFrom=null;selectedCard=null;resultShownFor=null;animationKey='';if(mode==='local')viewSide=$('autoFlip').checked?game.turn:'blue';$('resultPanel').classList.add('hidden');render();scheduleAI();};
async function doAction(action){if(!game||pending||transitionLock||!ready)return;pending=true;showError('gameError','');
 try{if(mode==='local'||mode==='single'){
 const motion=measureCardMotion(action,game);const shadow=hydrate(game);if(action.type==='move'||action.type==='pass')eng.perform(shadow,game.turn,action);
 else if(action.type==='resign'){shadow.status='finished';shadow.winner=shadow.turn==='blue'?'red':'blue';shadow.version++;shadow.lastMove={color:shadow.turn,resigned:true,at:Date.now()};}
 else if(action.type==='rematch'){game=eng.newGame();selectedCard=null;selectedFrom=null;animationKey='';pending=false;cue('turn');render();scheduleAI();return;}
 else throw Error('Unknown action');game=shadow;selectedCard=null;selectedFrom=null;
 const shouldFlip=mode==='local'&&$('autoFlip').checked&&shadow.status==='playing'&&(action.type==='move'||action.type==='pass');
 if(shouldFlip)transitionLock=true;
 cardFlight=motion;
 }else{
 const expected=game.version,code=session.code,side=session.side;let transactionError=null;
 const tx=await runTransaction(ref(db,`${ROOT}/${code}/game`),raw=>{if(!raw)return;try{if(raw.version!==expected)throw Error('The room changed; please try again.');return play({players:{blue:{uid:side==='blue'?uid:'opponent'},red:{uid:side==='red'?uid:'opponent'}},game:raw},uid,side,action)}catch(e){transactionError=e;return;}},{applyLocally:false});
 if(!tx.committed)throw transactionError||Error('Move was not accepted.');selectedCard=null;selectedFrom=null;
 }
 if(action.type==='move')cue('move');else if(action.type==='resign')cue('defeat');else cue('turn');
 }catch(e){showError('gameError',e.message);transitionLock=false;}finally{
 pending=false;
 if(mode==='local'||mode==='single'){
  render();
  const m=cardFlight;cardFlight=null;
  const shouldAutoFlip=!!m&&mode==='local'&&$('autoFlip').checked&&game?.status==='playing';
  if(m){
   transitionLock=true;
   requestAnimationFrame(()=>{
    animateCardMotion(m).catch(e=>showError('gameError','Card exchange: '+e.message)).finally(()=>{
      if(shouldAutoFlip&&mode==='local'&&game?.status==='playing'){
       viewSide=game.turn;selectedCard=null;selectedFrom=null;render();
      }
      transitionLock=false;
      scheduleAI();
    });
   });
  } else {transitionLock=false;scheduleAI();}
 }
}}
async function createRoom(){if(!uid||!db)return;showError('lobbyError','');$('createBtn').disabled=true;const name=cleanName($('playerName').value,'Player 1');localStorage.setItem(NAME_KEY,name);
 try{let outcome=null;for(let k=0;k<8;k++){const code=makeCode(crypto.getRandomValues(new Uint8Array(6)));const tx=await runTransaction(roomRef(code),v=>v===null?makeRoom(uid,name):undefined,{applyLocally:false});if(tx.committed){outcome={code,side:'blue'};break;}}if(!outcome)throw Error('Could not create a room.');enterOnline(outcome);
 }catch(e){showError('lobbyError',e.message)}finally{$('createBtn').disabled=!uid;}}
async function joinRoom(){if(!uid||!db)return;showError('lobbyError','');const code=$('roomInput').value.trim().toUpperCase(),name=cleanName($('playerName').value,'Player 2');if(!/^[A-HJ-NP-Z2-9]{6}$/.test(code)){showError('lobbyError','Enter the six-character room code.');return;}localStorage.setItem(NAME_KEY,name);
 try{const shot=await get(roomRef(code));if(!shot.exists())throw Error('No room with this code.');const room=shot.val();if(room.players?.blue?.uid===uid){enterOnline({code,side:'blue'});return;}if(room.players?.red?.uid===uid){enterOnline({code,side:'red'});return;}if(room.players?.red)throw Error('This room already has two players.');const tx=await runTransaction(ref(db,`${ROOT}/${code}/players/red`),v=>v===null?{uid,name}:undefined,{applyLocally:false});if(!tx.committed)throw Error('Another player has joined the room.');enterOnline({code,side:'red'});
 }catch(e){showError('lobbyError',e.message)}}
function enterOnline(s){cleanup();$('gameMenuPanel').classList.add('hidden');session=s;mode='online';viewSide=s.side;selectedCard=null;selectedFrom=null;animationKey='';localStorage.setItem(SESSION_KEY,JSON.stringify(s));ready=false;setScreens(true);$('waiting').classList.remove('hidden');$('gameplay').classList.add('hidden');$('waitingCode').textContent=s.code;
 unsubscribe=onValue(roomRef(s.code),snap=>{if(mode!=='online'||session?.code!==s.code)return;try{const r=viewRoom(s.code,snap.val(),uid,s.side);const motion=game?measureRemoteCardMotion(game,r.game):null;game=r.game;players=r.players;ready=r.ready;if(oldVersion!==null&&oldVersion!==game.version){selectedCard=null;selectedFrom=null;}oldVersion=game.version;showError('gameError','');render();if(motion&&motion.version!==game.version)requestAnimationFrame(()=>{transitionLock=true;animateCardMotion(motion).finally(()=>{transitionLock=false;});});}catch(e){showError('gameError',e.message)}},err=>showError('gameError','Realtime connection failed: '+err.message));}
$('localBtn').onclick=startLocal;$('createBtn').onclick=()=>void createRoom();$('joinBtn').onclick=()=>void joinRoom();$('roomInput').addEventListener('keydown',e=>{if(e.key==='Enter')void joinRoom()});
$('resumeBtn').onclick=()=>{if(onlineSession&&uid)enterOnline(onlineSession)};
$('gameMenuBtn').onclick=()=>{const showing=$('gameMenuPanel').classList.toggle('hidden')===false;$('gameMenuBtn').setAttribute('aria-expanded',String(showing));};
$('closeGameMenu').onclick=()=>{$('gameMenuPanel').classList.add('hidden');$('gameMenuBtn').setAttribute('aria-expanded','false');};
$('lobbyBtn').onclick=()=>{if(!confirm('Return to the hall menu?'))return;cleanup();mode=null;setScreens(false);showError('gameError','');};
$('copyBtn').onclick=async()=>{const url=location.origin+location.pathname+'?room='+session.code;try{if(navigator.share)await navigator.share({title:'Langschwert — Join my hall',url});else await navigator.clipboard.writeText(url);}catch{prompt('Invite link:',url)}};
$('soundCheck').onchange=()=>localStorage.setItem(SOUND_KEY,$('soundCheck').checked?'on':'off');
$('passBtn').onclick=()=>void doAction({type:'pass',cardIndex:selectedCard?.ci??0,version:game.version});
$('rematchBtn').onclick=()=>void doAction({type:'rematch',version:game.version});
$('resignBtn').onclick=()=>{if(confirm('Concede this bout?'))void doAction({type:'resign',version:game.version})};
// On the same device, tap the room badge to turn the board around for the other player.
$('roomTag').onclick=()=>{if(mode==='local'&&!transitionLock){viewSide=viewSide==='blue'?'red':'blue';selectedCard=null;selectedFrom=null;render()}};
$('flipBtn').onclick=()=>{if(mode==='local'&&!transitionLock){viewSide=viewSide==='blue'?'red':'blue';selectedCard=null;selectedFrom=null;animationKey=`${mode}:local:${game.version}`;render()}};
$('roomTag').style.cursor='pointer';$('roomTag').title='In local mode, tap to flip the viewpoint';
setScreens(false);
async function connect(){
 if(location.protocol==='file:'){$('connectState').textContent='Local file: play together offline. Host the web build to use Firebase.';return;}
 if(!firebaseConfig.apiKey){$('connectState').textContent='Firebase configuration missing; local mode is ready.';return;}
 try{const v='13.3.0';const [appSdk,authSdk,dbSdk]=await Promise.all([import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`),import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`),import(`https://www.gstatic.com/firebasejs/${v}/firebase-database.js`)]);const app=appSdk.initializeApp(firebaseConfig);db=dbSdk.getDatabase(app);ref=dbSdk.ref;runTransaction=dbSdk.runTransaction;get=dbSdk.get;onValue=dbSdk.onValue;const r=await authSdk.signInAnonymously(authSdk.getAuth(app));uid=r.user.uid;$('connectState').textContent='Firebase connected · Private rooms available';$('createBtn').disabled=false;$('joinBtn').disabled=false;if(onlineSession){$('resumeBtn').textContent='Resume room '+onlineSession.code;$('resumeBtn').classList.remove('hidden');}}
 catch(e){$('connectState').textContent='Online unavailable: '+e.message+' · Pass-and-play still works.';}
}
if(location.protocol==='https:' && 'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
void connect();
