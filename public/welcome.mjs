const audio = document.getElementById('welcome-audio');
const button = document.getElementById('welcome-play');
const status = document.getElementById('welcome-status');
const fullTrack = audio.getAttribute('src');

async function play(userRequested) {
  status.textContent = '';
  try {
    await audio.play();
  } catch (error) {
    if (userRequested && error.name !== 'AbortError') {
      status.textContent = 'Jingle Bells kunde inte spelas. Försök igen.';
    }
  }
}

for (const event of ['playing', 'pause', 'ended']) {
  audio.addEventListener(event, () => {
    button.textContent = audio.paused ? 'Spela Jingle Bells' : 'Pausa Jingle Bells';
  });
}

button.addEventListener('click', () => {
  if (!audio.paused) {
    audio.pause();
    return;
  }
  if (audio.getAttribute('src') !== fullTrack) audio.src = fullTrack;
  play(true);
});

function firstVisit() {
  try {
    if (sessionStorage.getItem('kretsverket-welcome')) return false;
    sessionStorage.setItem('kretsverket-welcome', 'played-or-offered');
    return true;
  } catch {
    return false;
  }
}

button.hidden = false;
if (firstVisit()) {
  audio.src = '/jingle-bells-intro.wav';
  play(false);
}
