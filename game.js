// Onitama base game (16 move cards). Each offset is relative to a player's view:
// +x right, -y forward. Red's offsets are rotated 180 degrees on the shared board.
'use strict';
const CARDS = Object.freeze([
 {name:'Tiger',stamp:'blue',moves:[[0,-2],[0,1]]},
 {name:'Dragon',stamp:'red',moves:[[-2,-1],[2,-1],[-1,1],[1,1]]},
 {name:'Frog',stamp:'red',moves:[[-2,0],[-1,-1],[1,1]]},
 {name:'Rabbit',stamp:'blue',moves:[[2,0],[1,-1],[-1,1]]},
 {name:'Crab',stamp:'blue',moves:[[-2,0],[0,-1],[2,0]]},
 {name:'Elephant',stamp:'red',moves:[[-1,-1],[1,-1],[-1,0],[1,0]]},
 {name:'Goose',stamp:'blue',moves:[[-1,-1],[-1,0],[1,0],[1,1]]},
 {name:'Rooster',stamp:'red',moves:[[1,-1],[1,0],[-1,0],[-1,1]]},
 {name:'Monkey',stamp:'blue',moves:[[-1,-1],[1,-1],[-1,1],[1,1]]},
 {name:'Mantis',stamp:'red',moves:[[-1,-1],[1,-1],[0,1]]},
 {name:'Horse',stamp:'red',moves:[[0,-1],[-1,0],[0,1]]},
 {name:'Ox',stamp:'blue',moves:[[0,-1],[1,0],[0,1]]},
 {name:'Crane',stamp:'blue',moves:[[0,-1],[-1,1],[1,1]]},
 {name:'Boar',stamp:'red',moves:[[-1,0],[0,-1],[1,0]]},
 {name:'Eel',stamp:'blue',moves:[[-1,-1],[1,0],[-1,1]]},
 {name:'Cobra',stamp:'red',moves:[[1,-1],[-1,0],[1,1]]}
]);
const shuffle = (array, random=Math.random) => {
 const a=[...array];for(let i=a.length-1;i>0;i--){let j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;
};
function newGame(random=Math.random){
 const board=Array.from({length:25},()=>null);
 for(let x=0;x<5;x++){
  board[x]={color:'red',master:x===2};
  board[20+x]={color:'blue',master:x===2};
 }
 const five=shuffle(CARDS.map(c=>c.name),random).slice(0,5);
 const next=CARDS.find(c=>c.name===five[4]).stamp;
 return {board,hands:{blue:five.slice(0,2),red:five.slice(2,4)},sideCard:five[4],turn:next,status:'playing',winner:null,lastMove:null,moveNumber:0,version:1,history:[],created:Date.now()};
}
function legalMoves(game,color,cardIndex,from){
 if(!['red','blue'].includes(color)||!Number.isInteger(cardIndex)||cardIndex<0||cardIndex>1||!Number.isInteger(from)||from<0||from>24)return [];
 const piece=game.board[from];if(!piece||piece.color!==color)return [];
 const card=CARDS.find(c=>c.name===game.hands[color][cardIndex]);if(!card)return [];
 const x=from%5,y=Math.floor(from/5),sign=color==='blue'?1:-1;
 return card.moves.map(([dx,dy])=>[x+sign*dx,y+sign*dy])
  .filter(([nx,ny])=>nx>=0&&nx<5&&ny>=0&&ny<5)
  .map(([nx,ny])=>ny*5+nx).filter(to=>!game.board[to]||game.board[to].color!==color);
}
function anyMove(game,color){
 for(let from=0;from<25;from++)for(let ci=0;ci<2;ci++)if(legalMoves(game,color,ci,from).length)return true;
 return false;
}
function exchange(game,color,cardIndex){
 const old=game.hands[color][cardIndex];game.hands[color][cardIndex]=game.sideCard;game.sideCard=old;
}
function perform(game,color,act){
 if(game.status!=='playing')throw new Error('The game has finished.');
 if(game.turn!==color)throw new Error('It is not your turn.');
 if(act.version!==game.version)throw new Error('Board has changed. Refresh and try again.');
 const ci=act.cardIndex;
 if(!Number.isInteger(ci)||ci<0||ci>1)throw new Error('Choose one of your two cards.');
 if(act.type==='pass'){
  if(anyMove(game,color))throw new Error('You have a legal move, so you cannot pass.');
  const card=game.hands[color][ci];exchange(game,color,ci);
  game.lastMove={color,pass:true,card,at:Date.now()};
 } else if(act.type==='move'){
  const from=act.from,to=act.to;
  if(!Number.isInteger(to)||!legalMoves(game,color,ci,from).includes(to))throw new Error('That is not a legal move.');
  const captured=game.board[to],piece=game.board[from],card=game.hands[color][ci];
  game.board[to]=piece;game.board[from]=null;exchange(game,color,ci);
  const enemy=color==='red'?'blue':'red';
  if(captured?.master || (piece.master && to===(color==='red'?22:2))){game.status='finished';game.winner=color;}
  game.lastMove={color,from,to,card,captured:!!captured,at:Date.now()};
 }else throw new Error('Unknown action.');
 game.history.push(game.lastMove);
 if(game.history.length>200)game.history.shift();
 if(game.status==='playing')game.turn=color==='blue'?'red':'blue';
 game.moveNumber++;game.version++;
 return game;
}
const api={CARDS,newGame,legalMoves,anyMove,perform,shuffle};
if (typeof module !== 'undefined' && module.exports) module.exports=api;
if (typeof globalThis !== 'undefined') globalThis.OnitamaEngine=api;
