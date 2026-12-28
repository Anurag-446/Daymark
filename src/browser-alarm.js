import alarmUrl from './daymark-alarm.mp3';

let context;
let clip;
let playing = false;

export function prepareBrowserAlarm() {
  const Audio = window.AudioContext;
  if (!Audio) return Promise.resolve();
  context ??= new Audio();
  // Resume during trusted input so a later timed alert can play on mobile browsers.
  const resumed = context.resume();
  clip ??= fetch(alarmUrl)
    .then((response) => {
      if (!response.ok) throw new Error('The alarm tone could not load.');
      return response.arrayBuffer();
    })
    .then((data) => context.decodeAudioData(data))
    .catch((error) => {
      clip = null;
      throw error;
    });
  return Promise.all([resumed, clip]);
}

export async function playBrowserAlarm() {
  if (playing) return true;
  if (context?.state !== 'running' || !clip) return false;
  const buffer = await clip;
  if (playing) return true;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  playing = true;
  source.onended = () => { playing = false; source.disconnect(); };
  source.start();
  return true;
}
