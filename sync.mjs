/* Reusable, testable game transitions for the familyGames/onitama namespace.
   No Firebase dependency here, so other game apps can reuse the room pattern. */
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_LENGTH = 6;

export function cleanName(input, fallback='Player') {
  return String(input ?? '').trim().slice(0,24) || fallback;
}
export function makeCode(randomBytes) {
  // 32-symbol alphabet: unbiased mapping of five bits per random byte.
  return Array.from(randomBytes.slice(0,ROOM_LENGTH), b => ROOM_ALPHABET[b & 31]).join('');
}
export function hydrateGame(g) {
  if (!g || typeof g !== 'object') throw Error('Game data missing.');
  return {
    ...g,
    board: Array.from({length:25},(_,i)=> g.board?.[i] ?? null),
    hands:{blue:Array.from({length:2},(_,i)=>g.hands?.blue?.[i] ?? ''),red:Array.from({length:2},(_,i)=>g.hands?.red?.[i] ?? '')},
    history: Array.isArray(g.history) ? g.history : Object.keys(g.history || {}).sort((a,b)=>Number(a)-Number(b)).map(i=>g.history[i]),
    lastMove:g.lastMove || null,
    winner:g.winner || null
  };
}
export function makeRoom(uid, name, now=Date.now()) {
  const engine=globalThis.OnitamaEngine;
  return {
    schema:1,
    createdAt:now,
    hostUid:uid,
    players:{blue:{uid,name:cleanName(name,'Player 1')}},
    game:engine.newGame()
  };
}
export function play(room, uid, side, action) {
  const engine=globalThis.OnitamaEngine;
  if (!room?.players?.red) throw Error('Your opponent has not joined yet.');
  if (room.players?.[side]?.uid !== uid) throw Error('This device is not the player for this colour.');
  const g=hydrateGame(room.game);
  if (action.version !== g.version) throw Error('The board has changed. Refresh and try again.');
  if (action.type === 'move' || action.type === 'pass') {
    engine.perform(g,side,action);
  } else if (action.type === 'resign') {
    if (g.status !== 'playing') throw Error('The game has finished.');
    g.status='finished';g.winner=side==='blue'?'red':'blue';g.version++;
    g.lastMove={color:side,resigned:true,at:Date.now()};
  } else if (action.type === 'rematch') {
    if (side!=='blue') throw Error('Only the host starts the rematch.');
    if (g.status!=='finished') throw Error('Finish the current game first.');
    const fresh=engine.newGame();
    fresh.version=g.version+1;
    return fresh;
  } else throw Error('Unknown action.');
  return g;
}
export function viewRoom(code,room,uid,side) {
  if (!room || room.players?.[side]?.uid!==uid) throw Error('Saved room is no longer associated with this device.');
  return {
    code,side,game:hydrateGame(room.game),
    players:{blue:room.players.blue?{name:room.players.blue.name}:null,red:room.players.red?{name:room.players.red.name}:null},
    ready:!!room.players.red,
    cardDefs:globalThis.OnitamaEngine.CARDS,
    updated:room.game?.version||1
  };
}
