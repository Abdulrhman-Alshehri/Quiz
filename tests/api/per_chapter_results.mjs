// Two chapters, two players: A wins chapter 1, B wins chapter 2. Chapter 2's results must rank B first
// on chapter points only; the final standings must rank A first on the total.
// Run against the local backend (tools/local-backend): it creates and ends a "[Test]" session.
//   SUPABASE_URL=http://localhost:54321 SUPABASE_KEY=... ADMIN_PASSCODE=... node tests/api/per_chapter_results.mjs
const BASE = process.env.SUPABASE_URL || 'http://localhost:54321';
const KEY = process.env.SUPABASE_KEY || 'local-dev-publishable-key-000000';
const PASS = process.env.ADMIN_PASSCODE || 'local-dev-passcode';
if (!/localhost|127\.0\.0\.1/.test(BASE)) throw new Error('Run this against the local backend only');
const URL = BASE + '/rest/v1/rpc/';
const rpc = async (fn, body) => { const r = await fetch(URL + fn, { method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY, authorization: 'Bearer ' + KEY }, body: JSON.stringify(body) }); const txt = await r.text(); const j = txt ? JSON.parse(txt) : null; if (!r.ok) throw new Error(fn + ': ' + JSON.stringify(j)); return j; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = []; const check = (n, c, d = '') => { ok.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c ? '  ' + d : ''}`); };
const login = await rpc('admin_login', { p_passcode: PASS }); const t = login.token || login.adminToken || login;
const sess = await rpc('admin_create_session', { p_admin_token: t, p_title: '[Test] per chapter', p_settings: { timing: 'fixed', durationSeconds: 8 } });
const id = sess.id || sess.sessionId || sess.session?.id; const code = sess.code || sess.session?.code;
const A = await rpc('join_session', { p_code: code, p_display_name: 'Alpha' }); const B = await rpc('join_session', { p_code: code, p_display_name: 'Bravo' });
const tok = (x) => x.token || x.participantToken;
const get = () => rpc('admin_get_session', { p_admin_token: t, p_session_id: id });
async function playChapter(chId, winner, loser) {
  await rpc('admin_start_chapter', { p_admin_token: t, p_session_id: id, p_chapter_id: chId });
  for (;;) {
    let s; try { await rpc('admin_next_question', { p_admin_token: t, p_session_id: id }); } catch (e) { if (/NO_MORE|no more|CHAPTER_DONE|NO_QUESTION/i.test(e.message)) break; throw e; }
    s = await get(); const q = s.question;
    const wait = new Date(q.startedAt) - Date.now(); if (wait > 0) await sleep(wait + 200);
    const right = q.correctOptionIds; const wrong = q.options.map((o) => o.id).filter((x) => !right.includes(x));
    await rpc('submit_answer', { p_token: tok(winner), p_question_id: q.id, p_option_ids: right });
    await rpc('submit_answer', { p_token: tok(loser), p_question_id: q.id, p_option_ids: q.type === 'multiple' ? [wrong[0]] : [wrong[0]] });
    await rpc('admin_reveal', { p_admin_token: t, p_session_id: id });
    const st = await get(); if (st.question && st.question.index >= st.question.total) break;
  }
  await rpc('admin_finish_chapter', { p_admin_token: t, p_session_id: id, p_force: false });
}
const s0 = await get(); const chapters = (s0.chapters || []).sort((a, b) => a.order - b.order);
console.log('chapters', chapters.map((c) => c.id + ':' + c.questionCount).join(' '), 'keys', Object.keys(s0).join(','));
await playChapter(chapters[0].id, A, B);
let scr = await rpc('get_screen_state', { p_code: code });
check('chapter 1 results: scope is chapter', scr.leaderboardScope === 'chapter', scr.leaderboardScope);
check('chapter 1 results: Alpha first', scr.leaderboard[0].displayName === 'Alpha', JSON.stringify(scr.leaderboard));
await rpc('admin_start_chapter', { p_admin_token: t, p_session_id: id, p_chapter_id: chapters[1].id });
let pb = await rpc('get_participant_state', { p_token: tok(A) });
check('chapter 2 intro: Alpha starts chapter 2 on 0 points', pb.standingScope === 'chapter' && pb.standing.totalPoints === 0, JSON.stringify(pb.standing));
// play chapter 2 from its intro
for (;;) {
  await rpc('admin_next_question', { p_admin_token: t, p_session_id: id });
  const s = await get(); const q = s.question; const wait = new Date(q.startedAt) - Date.now(); if (wait > 0) await sleep(wait + 200);
  const right = q.correctOptionIds; const wrong = q.options.map((o) => o.id).filter((x) => !right.includes(x));
  await rpc('submit_answer', { p_token: tok(B), p_question_id: q.id, p_option_ids: right });
  await rpc('submit_answer', { p_token: tok(A), p_question_id: q.id, p_option_ids: [wrong[0]] });
  await rpc('admin_reveal', { p_admin_token: t, p_session_id: id });
  if (q.index >= q.total) break;
}
await rpc('admin_finish_chapter', { p_admin_token: t, p_session_id: id, p_force: false });
scr = await rpc('get_screen_state', { p_code: code });
check('chapter 2 results: Bravo first on chapter 2 points', scr.leaderboard[0].displayName === 'Bravo' && scr.leaderboard[0].totalPoints > 0, JSON.stringify(scr.leaderboard));
check('chapter 2 results: Alpha has 0 in chapter 2', scr.leaderboard.find((r) => r.displayName === 'Alpha').totalPoints === 0);
pb = await rpc('get_participant_state', { p_token: tok(B) });
check('chapter 2 results: Bravo\'s phone says rank 1 in the chapter', pb.standingScope === 'chapter' && pb.standing.rank === 1, JSON.stringify(pb.standing));
const adm = await get();
const lbA = (adm.leaderboard || []).find((r) => r.displayName === 'Alpha');
check('console still ranks on the total', lbA && lbA.rank === 1, JSON.stringify(adm.leaderboard));
await rpc('admin_end_session', { p_admin_token: t, p_session_id: id });
scr = await rpc('get_screen_state', { p_code: code });
check('ended: scope is session and Alpha first on the total', scr.leaderboardScope === 'session' && scr.leaderboard[0].displayName === 'Alpha', JSON.stringify(scr.leaderboard));
const pa = await rpc('get_participant_state', { p_token: tok(A) });
check('ended: Alpha\'s phone shows the total', pa.standingScope === 'session' && pa.standing.rank === 1 && pa.standing.totalPoints > 0, JSON.stringify(pa.standing));
console.log(`${ok.filter(Boolean).length}/${ok.length} checks passed`);
if (ok.includes(false)) process.exit(1);
