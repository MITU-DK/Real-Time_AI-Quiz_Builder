// Plays a heist game with the real handlers on the shared harness. Boxes are dealt in a random order, so tests that need a
// certain box ask for it by kind.
const { setupGame } = require('./gameHarness.cjs');

const PIN = '123456';

async function heistGame(t, { names = ['Ann', 'Bob', 'Cy'], questions = 2, teams = null } = {}) {
  const game = await setupGame(t, { questions, status: 'in_progress', phase: 'question' });
  await game.db.query("UPDATE game_sessions SET mode = 'heist', team_count = $1", [teams ? 2 : 0]);
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  const { handleHeist } = require('../src/socket/handlers/heist.handler');
  const { closeRound } = require('../src/socket/handlers/endQuestion');
  const players = {};
  for (const [i, name] of names.entries()) {
    const id = await game.addPlayer(name, { teamIndex: teams?.[i] });
    const socket = game.playerSocket(id);
    socket.data.nickname = name;
    handleSubmitAnswer(game.namespace, socket);
    handleHeist(game.namespace, socket);
    players[name] = { id, socket };
  }
  const call = (name, event, payload) => new Promise((resolve, reject) => {
    Promise.resolve(players[name].socket.fire(event, { pin: PIN, questionIndex: 0, ...payload }, resolve)).catch(reject);
  });
  // Everyone's answers for the round: right or wrong. Closing by hand keeps the result for the test.
  const round = async (answers, index = 0) => {
    const { rows } = await game.db.query('SELECT id FROM questions WHERE question_order = $1', [index]);
    for (const [name, right] of Object.entries(answers)) {
      await game.db.query(`INSERT INTO responses(session_id, participant_id, question_id, selected_option_index, is_correct, response_time_ms, points_awarded, streak)
        VALUES (1, $1, $2, $3, $4, 100, $5, $6)`, [players[name].id, rows[0].id, right ? 0 : 1, right, right ? 1000 : 0, right ? 1 : 0]);
    }
    return closeRound(1, index);
  };
  const boxOf = async (name, kind, amount) => {
    const { rows } = await game.db.query('SELECT boxes FROM heist_chests WHERE participant_id = $1 ORDER BY id DESC LIMIT 1', [players[name].id]);
    return rows[0].boxes.findIndex(b => b.kind === kind && (amount === undefined || b.amount === amount));
  };
  const open = async (name, kind, amount) => call(name, 'open_chest', { box: await boxOf(name, kind, amount) });
  const steal = (name, victim) => call(name, 'steal_from', { playerId: players[victim].id });
  const scores = async () => Object.fromEntries((await game.db.query(
    'SELECT p.nickname, s.score FROM participant_scores s JOIN participants p ON p.id = s.participant_id ORDER BY p.id')).rows.map(r => [r.nickname, r.score]));
  const session = async () => (await game.db.query('SELECT * FROM game_sessions WHERE id = 1')).rows[0];
  return { ...game, players, call, round, open, steal, boxOf, scores, session };
}

module.exports = { heistGame, PIN };
