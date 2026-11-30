// Checks the log parser against sample lines in the format Tarkov writes. Run with: npm test
const { RaidParser, parseTimestamp } = require('../dist/main/logWatcher.js');
const assert = require('assert');
const p = new RaidParser();
const L = (t, m) => `2026-11-28 14:${t} -06:00|0.16.0.1.40000|Info|application|${m}`;
p.line(L('00:00.000', 'Session mode: Pve'));
assert.equal(p.state.sessionMode, 'pve');
p.line(L('01:00.000', 'scene preset path:maps/city_preset.bundle rcid:city.ScenesPreset.asset'));
assert.equal(p.state.phase, 'loading'); assert.equal(p.state.mapName, 'Streets');
p.line(L('01:41.000', 'LocationLoaded:12.31 real:41.27'));
assert.equal(p.state.phase, 'matching'); assert.equal(p.state.loadSeconds, 41.3);
p.line(L('02:50.000', 'MatchingCompleted:5,00 real:72,4'));
assert.equal(p.state.queueSeconds, 72.4);
p.line(L('02:51.000', "TRACE-NetworkGameCreate profileStatus: 'Profileid: abc, Status: Busy, RaidMode: Online, Ip: 1.2.3.4, Port: 17000, Location: bigmap, Sid: x, GameMode: deathmatch, shortId: AB12CD'"));
assert.equal(p.state.mapName, 'Customs'); assert.equal(p.state.raidId, 'AB12CD');
p.line(L('03:00.000', 'GameStarting'));  assert.equal(p.state.phase, 'starting');
p.line(L('03:10.000', 'GameStarted'));   assert.equal(p.state.phase, 'in-raid');
assert.equal(p.state.startedAt, Date.parse('2026-11-28T14:03:10.000-06:00'));
p.line('2026-11-28 14:40:10.000 -06:00|0.16.0.1.40000|Info|push-notifications|Got notification | UserMatchOver');
assert.equal(p.state.phase, 'ended'); assert.equal(p.state.endedAt - p.state.startedAt, 37*60*1000);
p.line(L('41:00.000', 'scene preset path:maps/factory_day_preset.bundle'));
p.line(L('41:20.000', 'Network game matching aborted'));
assert.equal(p.state.phase, 'idle'); assert.equal(p.state.mapName, null);
p.line(L('42:00.000', 'Session mode: Regular')); assert.equal(p.state.sessionMode, 'regular');
assert.equal(parseTimestamp('garbage'), null);
assert.equal(p.line('not a log line'), false);
// PVE raid end: the client posts the raid result to the backend (no UserMatchOver push).
{
  const r = new RaidParser();
  const B = (t, url) => `2026-11-28 16:${t} -06:00|0.16.0.1.40000|Info|backend|---> Request HTTPS, id [42]: URL: https://prod-01.escapefromtarkov.com${url}, crc: .`;
  r.line(L('00:00.000', 'GameStarted').replace('14:', '16:'));
  assert.equal(r.state.phase, 'in-raid');
  r.line(B('20:00.000', '/client/game/profile/items/moving'));
  assert.equal(r.state.phase, 'in-raid');
  r.line(B('25:00.000', '/client/match/local/end'));
  assert.equal(r.state.phase, 'ended', 'PVE raid end from the backend log');
  assert.equal(r.state.endedAt - r.state.startedAt, 25 * 60 * 1000);
  // An old end line read after a newer raid started doesn't end that raid.
  const r2 = new RaidParser();
  r2.line(L('00:00.000', 'GameStarted').replace('14:', '17:'));
  r2.line(B('25:00.000', '/client/match/local/end'));
  assert.equal(r2.state.phase, 'in-raid');
  // Died: no result line, but the menus reload the profile, which ends the raid.
  const r3 = new RaidParser();
  r3.line(L('00:00.000', 'GameStarted').replace('14:', '16:'));
  r3.line(B('12:00.000', '/client/game/profile/list'));
  assert.equal(r3.state.phase, 'ended', 'raid ends when the menus reload the profile');
  assert.equal(r3.state.endedAt - r3.state.startedAt, 12 * 60 * 1000);
  // ...but a profile load from before the raid (older line read late) doesn't.
  const r4 = new RaidParser();
  r4.line(L('00:00.000', 'GameStarted').replace('14:', '16:'));
  r4.line(B('00:00.000', '/client/game/profile/list').replace('16:', '15:'));
  assert.equal(r4.state.phase, 'in-raid');
}
console.log('parser: all assertions passed');

// ---- Quest and flea events from notifications logs (JSON payload follows the log line)
{
  const q = new RaidParser();
  const N = (t) => `2026-11-28 15:${t} -06:00|0.16.0.1.40000|Info|push-notifications|Got notification | ChatMessageReceived`;
  q.line('2026-11-28 14:00:00.000 -06:00|0.16.0.1.40000|Info|application|Session mode: Pve');
  for (const l of [N('00:00.000'), '{', '  "type": "new_message",', '  "eventId": "ev1",', '  "message": { "type": 10, "templateId": "5936d90786f7742b1420ba5b description", "text": "" }', '}']) q.line(l);
  for (const l of [N('01:00.000'), '{', '"eventId": "ev2",', '"message": { "type": 4, "templateId": "5bdabfb886f7743e152e867e 0",', '"systemData": { "buyerNickname": "x", "soldItem": "57347ca924597744596b4e71", "itemCount": 1 },', '"items": { "data": [ { "_tpl": "5449016a4bdc2d6f028b456f", "upd": { "StackObjectsCount": 500000 } }, { "_tpl": "5449016a4bdc2d6f028b456f", "upd": { "StackObjectsCount": 12000 } } ] } }', '}']) q.line(l);
  for (const l of [N('02:00.000'), '{', '"eventId": "ev3",', '"message": { "type": 12, "templateId": "5936d90786f7742b1420ba5b successMessageText" }', '}']) q.line(l);
  // a player chat message is ignored; a truncated payload doesn't swallow the next entry
  for (const l of [N('03:00.000'), '{', '"message": { "type": 1, "text": "hi" }', '}']) q.line(l);
  q.line(N('04:00.000'));
  q.line('2026-11-28 15:04:01.000 -06:00|0.16.0.1.40000|Info|application|GameStarted');
  assert.equal(q.state.phase, 'in-raid');
  assert.deepEqual(q.events.map((e) => [e.kind, e.mode]), [['quest', 'pve'], ['flea-sold', 'pve'], ['quest', 'pve']]);
  assert.equal(q.events[0].status, 'started');
  assert.equal(q.events[0].taskId, '5936d90786f7742b1420ba5b');
  assert.equal(q.events[1].roubles, 512000);
  assert.equal(q.events[1].itemId, '57347ca924597744596b4e71');
  assert.equal(q.events[2].status, 'finished');
  console.log('notification events: all assertions passed');
}

// Log health: a Tarkov patch that changes the log lines shows a warning instead of silence.
{
  const A = (t, m) => `2026-11-29 10:${t} +00:00|0.16.0.1.40000|Info|application|${m}`;
  const B = (t, url) => `2026-11-29 10:${t} +00:00|0.16.0.1.40000|Info|backend|---> Request HTTPS, id [42]: URL: https://prod-01.escapefromtarkov.com${url}, crc: .`;
  // Normal raids: no warning. The end is logged twice (request and response), counted once.
  const ok = new RaidParser();
  ok.live = true;
  ok.line(A('00:00.000', 'Session mode: Pve'));
  for (const m of ['10', '30']) {
    ok.line(A(`${m}:00.000`, 'GameStarted'));
    ok.line(B(`${Number(m) + 9}:00.000`, '/client/match/local/end'));
    ok.line(B(`${Number(m) + 9}:00.500`, '/client/match/local/end'));
  }
  assert.equal(ok.state.logWarning, null);

  // Raids end but their start never shows: warning after two.
  const broken = new RaidParser();
  broken.live = true;
  broken.line(A('00:00.000', 'Session mode: Pve'));
  broken.line(B('09:00.000', '/client/match/local/end'));
  assert.equal(broken.state.logWarning, null, 'one miss is not enough');
  assert.equal(broken.line(B('29:00.000', '/client/match/local/end')), true, 'the warning counts as a change');
  assert.match(broken.state.logWarning, /patch/);
  broken.line(A('40:00.000', 'GameStarted'));
  broken.line(B('49:00.000', '/client/match/local/end'));
  assert.equal(broken.state.logWarning, null, 'clears once raids are seen again');

  // No "Session mode" line in a long session: warning.
  const nomode = new RaidParser();
  nomode.live = true;
  for (let i = 0; i < 3000; i++) nomode.line(A('00:00.000', `something ${i}`));
  assert.match(nomode.state.logWarning, /PVE or PVP/);
  nomode.newSession();
  assert.equal(nomode.state.logWarning, null, 'a game restart starts over');

  // Not counted while old logs are being read at startup (they arrive out of order).
  const startup = new RaidParser();
  startup.line(B('09:00.000', '/client/match/local/end'));
  startup.line(B('29:00.000', '/client/match/local/end'));
  assert.equal(startup.state.logWarning, null);
  console.log('log health: all assertions passed');
}

// A character split across two reads of the log file stays in one piece.
{
  const { StringDecoder } = require('string_decoder');
  const buf = Buffer.from('Кордон\n', 'utf8');
  const d = new StringDecoder('utf8');
  assert.equal(d.write(buf.subarray(0, 3)) + d.write(buf.subarray(3)), 'Кордон\n');
}
