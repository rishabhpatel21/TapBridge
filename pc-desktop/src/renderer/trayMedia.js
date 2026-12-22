// Pure helpers for the tray "now playing" card. Loaded by tray.html and by the tests.
(function (root) {
  var STATES = ['playing', 'paused', 'stopped', 'unknown'];
  var MAX_TEXT = 120;
  var MAX_PLAYERS = 12;

  function text(value) {
    return typeof value === 'string' ? value.slice(0, MAX_TEXT) : '';
  }

  // Keeps only well-formed players so one bad row cannot break the panel.
  function cleanPlayers(value) {
    if (!Array.isArray(value)) return [];
    var seen = {};
    var players = [];
    for (var i = 0; i < value.length && players.length < MAX_PLAYERS; i += 1) {
      var row = value[i];
      if (!row || typeof row !== 'object') continue;
      if (typeof row.id !== 'string' || row.id.length === 0 || seen[row.id]) continue;
      seen[row.id] = true;
      players.push({
        id: row.id,
        app: text(row.app) || 'Player',
        title: text(row.title),
        artist: text(row.artist),
        state: STATES.indexOf(row.state) >= 0 ? row.state : 'unknown'
      });
    }
    return players;
  }

  // The player the main buttons control: the one the owner picked, else the one playing,
  // else the first.
  function currentPlayer(players, selectedId) {
    if (!players || players.length === 0) return null;
    for (var i = 0; i < players.length; i += 1) {
      if (players[i].id === selectedId) return players[i];
    }
    for (var j = 0; j < players.length; j += 1) {
      if (players[j].state === 'playing') return players[j];
    }
    return players[0];
  }

  function describeTrack(player) {
    if (!player) return '';
    return [player.title, player.artist]
      .filter(function (part) {
        return part.length > 0;
      })
      .join(' \u00b7 ');
  }

  // One glyph only: pause while playing, play otherwise.
  function playPauseGlyph(player) {
    return player && player.state === 'playing' ? '\u23f8' : '\u25b6';
  }

  var api = {
    cleanPlayers: cleanPlayers,
    currentPlayer: currentPlayer,
    describeTrack: describeTrack,
    playPauseGlyph: playPauseGlyph
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TrayMedia = api;
})(typeof window !== 'undefined' ? window : globalThis);
