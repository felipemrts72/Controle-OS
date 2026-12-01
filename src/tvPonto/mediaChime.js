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
  function start(options, done) {
    stop();
    if (!ready) {
      done();
      return;
    }
    const request = ++generation;
    let index = 0;
    function next() {
      if (request !== generation || disposed) return;
      const remaining = (options.deadline - performance.now()) / 1000;
      if (remaining <= 0 || index >= options.sources.length) {
        stop();
        done();
        return;
      }
      const url = options.sources[index++] || '/tv-audio/3.wav';
      signature = '';
      element.src = url;
      element.volume = options.volume / 100;
      playing = true;
      const finish = () => {
        if (request === generation) {
          stop();
          done();
        }
      };
      element.onplaying = () => {
        clearTimeout(timer);
        timer = setTimeout(
          finish,
          Math.min(options.deadline - performance.now(), (options.limit || Infinity) * 1000),
        );
      };
      element.onended = () => {
        if (request === generation) {
          stop();
          done();
        }
      };
      let handled = false;
      const failed = (e) => {
        if (request !== generation || handled) return;
        handled = true;
        if (e?.name === 'NotAllowedError') {
          ready = false;
          stop();
          report(states.blocked);
          done();
          return;
        }
        options.onFallback?.();
        next();
      };
      element.onerror = failed;
      try {
        element.play()?.catch(failed);
      } catch (e) {
        failed(e);
      }
      clearTimeout(timer);
      timer = setTimeout(finish, remaining * 1000);
    }
    next();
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
  return { initialize, start, stop, dispose };
}
