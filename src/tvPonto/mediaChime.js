export function mediaChime(report, states) {
  let element = null,
    timer = null,
    signature = '',
    disposed = false,
    playing = false,
    ready = false,
    generation = 0;
  function source(key) {
    if (key !== signature) {
      element.src = '/tv-audio/' + key + '.wav';
      signature = key;
    }
  }
  function begin(probe) {
    const request = ++generation;
    const success = () => {
      if (!disposed && request === generation) {
        ready = true;
        report(states.ready);
      }
    };
    const failed = (e) => {
      if (!disposed && request === generation) {
        ready = false;
        playing = false;
        report(e?.name === 'NotAllowedError' ? states.blocked : states.error);
      }
    };
    element.onplaying = success;
    element.onerror = failed;
    element.onended = () => {
      playing = false;
    };
    try {
      const promise = element.play();
      promise?.then(success, failed);
    } catch (e) {
      failed(e);
    }
    if (!probe) playing = true;
  }
  function initialize() {
    if (disposed || ready) return;
    try {
      if (!element) element = new Audio();
      if (!element.canPlayType('audio/wav')) {
        report(states.error);
        return;
      }
      source('ativar');
      report(states.blocked);
      begin(true);
    } catch {
      report(states.error);
    }
  }
  function stop() {
    clearTimeout(timer);
    if (playing) {
      generation++;
      playing = false;
      element.pause();
    }
  }
  function play(volume, duration, remaining) {
    if (!ready) return false;
    try {
      stop();
      const limit = Math.min(duration, remaining);
      source(String(duration));
      element.volume = volume / 100;
      element.currentTime = 0;
      begin(false);
      timer = setTimeout(stop, limit * 1000);
      return true;
    } catch {
      report(states.error);
      return false;
    }
  }
  function dispose() {
    disposed = true;
    clearTimeout(timer);
    generation++;
    if (element) {
      element.onplaying = null;
      element.onerror = null;
      element.onended = null;
      element.pause();
      element.removeAttribute('src');
      element.load();
    }
  }
  return { initialize, play, stop, dispose };
}
