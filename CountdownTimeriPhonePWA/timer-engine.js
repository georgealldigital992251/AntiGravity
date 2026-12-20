(function (global) {
  "use strict";

  function cryptoRandomIntInclusive(minInt, maxInt) {
    var low = Math.max(0, Math.round(minInt));
    var high = Math.max(low, Math.round(maxInt));
    if (low === high) return low;

    var range = high - low + 1;
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      var maxUnbiased = Math.floor(0x100000000 / range) * range;
      var buf = new Uint32Array(1);
      while (true) {
        crypto.getRandomValues(buf);
        if (buf[0] < maxUnbiased) {
          return low + (buf[0] % range);
        }
      }
    }
    return low + Math.floor(Math.random() * range);
  }

  function formatHMS(secondsFloat) {
    var clamped = Math.max(0, Math.ceil(secondsFloat));
    var h = Math.floor(clamped / 3600);
    var m = Math.floor((clamped % 3600) / 60);
    var s = clamped % 60;
    return (
      String(h).padStart(2, "0") +
      ":" +
      String(m).padStart(2, "0") +
      ":" +
      String(s).padStart(2, "0")
    );
  }

  function formatCompact(totalSeconds) {
    var clamped = Math.max(0, Math.round(totalSeconds));
    var h = Math.floor(clamped / 3600);
    var m = Math.floor((clamped % 3600) / 60);
    var s = clamped % 60;
    if (h > 0) {
      return h + "h " + String(m).padStart(2, "0") + "m " + String(s).padStart(2, "0") + "s";
    }
    if (m > 0) {
      return m + "m " + String(s).padStart(2, "0") + "s";
    }
    return s + "s";
  }

  function validateConfig(cfg) {
    var needsSpecific =
      cfg.mode === "specific" || (cfg.repeatEnabled && cfg.cycleRestartMode === "userSetTime");
    var needsRandom =
      cfg.mode === "random" || (cfg.repeatEnabled && cfg.cycleRestartMode === "newRandomTime");

    if (needsSpecific && cfg.specificSeconds < 1) {
      return "Specific timer duration must be at least 1 second.";
    }
    if (needsRandom) {
      if (cfg.randomMinSeconds < 1) {
        return "Random minimum time must be at least 1 second.";
      }
      if (cfg.randomMaxSeconds < 1) {
        return "Random maximum time must be at least 1 second.";
      }
      if (cfg.randomMinSeconds > cfg.randomMaxSeconds) {
        return "Random minimum time cannot be greater than maximum time.";
      }
    }
    if (cfg.repeatEnabled && !cfg.infiniteCycles && cfg.totalCycles < 1) {
      return "Number of cycles must be at least 1.";
    }
    if (cfg.interCycleDelaySeconds < 0) {
      return "Delay between cycles cannot be negative.";
    }
    return null;
  }

  function TimerEngine(randomFn) {
    this._randomFn = randomFn || cryptoRandomIntInclusive;
    this.activeConfig = {
      mode: "specific",
      specificSeconds: 60,
      randomMinSeconds: 30,
      randomMaxSeconds: 180,
      repeatEnabled: false,
      infiniteCycles: false,
      totalCycles: 3,
      cycleRestartMode: "userSetTime",
      interCycleDelaySeconds: 0
    };
    this.state = "idle"; // idle | running | paused | betweenCycles | completed
    this.currentCycle = 0;
    this.currentCycleDurationSeconds = 60;
    this.remainingSeconds = 60;
    this.delayRemainingSeconds = 0;
    this.currentSourceLabel = "Fixed";
    this.history = [];
    this._initialRolledDurationSeconds = 60;
    this._initialSourceLabel = "Fixed";

    this.onCycleStarted = null;
    this.onCycleReachedZero = null;
    this.onAllCyclesCompleted = null;
    this.onStateChanged = null;
  }

  TimerEngine.prototype.effectiveTotalCycles = function () {
    if (!this.activeConfig.repeatEnabled) return 1;
    if (this.activeConfig.infiniteCycles) return 0;
    return Math.max(1, this.activeConfig.totalCycles);
  };

  TimerEngine.prototype.isInfiniteCycles = function () {
    return !!(this.activeConfig.repeatEnabled && this.activeConfig.infiniteCycles);
  };

  TimerEngine.prototype.progressFraction = function () {
    if (this.state === "betweenCycles") {
      if (this.activeConfig.interCycleDelaySeconds <= 0) return 0;
      return Math.max(0, Math.min(1, this.delayRemainingSeconds / this.activeConfig.interCycleDelaySeconds));
    }
    if (this.currentCycleDurationSeconds <= 0) return 0;
    return Math.max(0, Math.min(1, this.remainingSeconds / this.currentCycleDurationSeconds));
  };

  TimerEngine.prototype.previewRandomSeconds = function (minSec, maxSec) {
    return this._randomFn(minSec, maxSec);
  };

  TimerEngine.prototype.startNew = function (config, preRolledRandomSeconds, nowMs) {
    var err = validateConfig(config);
    if (err) return err;

    this.activeConfig = Object.assign({}, config);
    this.history = [];
    this.currentCycle = 1;

    var firstDuration;
    var sourceLabel;
    if (this.activeConfig.mode === "specific") {
      firstDuration = this.activeConfig.specificSeconds;
      sourceLabel = "Fixed";
    } else {
      if (
        typeof preRolledRandomSeconds === "number" &&
        preRolledRandomSeconds >= this.activeConfig.randomMinSeconds &&
        preRolledRandomSeconds <= this.activeConfig.randomMaxSeconds
      ) {
        firstDuration = preRolledRandomSeconds;
      } else {
        firstDuration = this._randomFn(
          this.activeConfig.randomMinSeconds,
          this.activeConfig.randomMaxSeconds
        );
      }
      sourceLabel = "Random";
    }

    this._initialRolledDurationSeconds = firstDuration;
    this._initialSourceLabel = sourceLabel;
    this._beginCycle(1, firstDuration, sourceLabel, nowMs || Date.now());
    return null;
  };

  TimerEngine.prototype.restartWithUserSetTime = function (config, userSetSeconds, nowMs) {
    if (userSetSeconds < 1) {
      return "User-set restart time must be at least 1 second.";
    }
    var nextCfg = Object.assign({}, config || this.activeConfig, {
      mode: "specific",
      specificSeconds: userSetSeconds
    });
    return this.startNew(nextCfg, null, nowMs || Date.now());
  };

  TimerEngine.prototype.pause = function () {
    if (this.state === "running" || this.state === "betweenCycles") {
      this._setState("paused");
    }
  };

  TimerEngine.prototype.resume = function () {
    if (this.state !== "paused") return;
    if (this.delayRemainingSeconds > 0) {
      this._setState("betweenCycles");
    } else if (this.remainingSeconds > 0) {
      this._setState("running");
    }
  };

  TimerEngine.prototype.reset = function (displaySeconds, sourceLabel) {
    this.currentCycle = 0;
    this.currentCycleDurationSeconds = Math.max(0, displaySeconds);
    this.remainingSeconds = Math.max(0, displaySeconds);
    this.delayRemainingSeconds = 0;
    this.currentSourceLabel = sourceLabel || "Ready";
    this._setState("idle");
  };

  TimerEngine.prototype.advance = function (elapsedSeconds, nowMs) {
    if (elapsedSeconds <= 0) return;
    var remainingElapsed = elapsedSeconds;
    var cursorMs = (nowMs || Date.now()) - elapsedSeconds * 1000;
    var steps = 0;

    while (remainingElapsed > 0 && steps < 2000) {
      steps++;
      if (this.state === "betweenCycles") {
        if (remainingElapsed >= this.delayRemainingSeconds) {
          var used = this.delayRemainingSeconds;
          remainingElapsed -= used;
          cursorMs += used * 1000;
          this.delayRemainingSeconds = 0;
          this._startNextCycle(cursorMs);
        } else {
          this.delayRemainingSeconds -= remainingElapsed;
          remainingElapsed = 0;
        }
      } else if (this.state === "running") {
        if (remainingElapsed >= this.remainingSeconds) {
          var consumed = this.remainingSeconds;
          remainingElapsed -= consumed;
          cursorMs += consumed * 1000;
          this.remainingSeconds = 0;
          this._completeCurrentCycle(cursorMs);
        } else {
          this.remainingSeconds -= remainingElapsed;
          remainingElapsed = 0;
        }
      } else {
        break;
      }
    }
  };

  TimerEngine.prototype._beginCycle = function (cycleNumber, durationSeconds, sourceLabel, nowMs) {
    this.currentCycle = cycleNumber;
    this.currentCycleDurationSeconds = durationSeconds;
    this.remainingSeconds = durationSeconds;
    this.delayRemainingSeconds = 0;
    this.currentSourceLabel = sourceLabel;

    this.history.push({
      cycleNumber: cycleNumber,
      durationSeconds: durationSeconds,
      sourceLabel: sourceLabel,
      startedAtMs: nowMs,
      completedAtMs: null,
      isCompleted: false
    });

    this._setState("running");
    if (this.onCycleStarted) {
      this.onCycleStarted({
        cycleNumber: this.currentCycle,
        totalCycles: this.effectiveTotalCycles(),
        isInfinite: this.isInfiniteCycles(),
        durationSeconds: durationSeconds,
        sourceLabel: sourceLabel
      });
    }
  };

  TimerEngine.prototype._completeCurrentCycle = function (nowMs) {
    if (this.history.length > 0) {
      var rec = this.history[this.history.length - 1];
      rec.completedAtMs = nowMs;
      rec.isCompleted = true;
    }

    var evt = {
      cycleNumber: this.currentCycle,
      totalCycles: this.effectiveTotalCycles(),
      isInfinite: this.isInfiniteCycles(),
      durationSeconds: this.currentCycleDurationSeconds,
      sourceLabel: this.currentSourceLabel
    };

    if (this.onCycleReachedZero) {
      this.onCycleReachedZero(evt);
    }

    var hasMore = this.isInfiniteCycles() || this.currentCycle < this.effectiveTotalCycles();
    if (hasMore) {
      if (this.activeConfig.interCycleDelaySeconds > 0) {
        this.delayRemainingSeconds = this.activeConfig.interCycleDelaySeconds;
        this._setState("betweenCycles");
      } else {
        this._startNextCycle(nowMs);
      }
    } else {
      this._setState("completed");
      if (this.onAllCyclesCompleted) {
        this.onAllCyclesCompleted(evt);
      }
    }
  };

  TimerEngine.prototype._startNextCycle = function (nowMs) {
    var nextCycle = this.currentCycle + 1;
    var nextDuration;
    var nextSource;

    if (this.activeConfig.cycleRestartMode === "newRandomTime") {
      nextDuration = this._randomFn(
        this.activeConfig.randomMinSeconds,
        this.activeConfig.randomMaxSeconds
      );
      nextSource = "Random";
    } else if (this.activeConfig.cycleRestartMode === "repeatInitialTime") {
      nextDuration = this._initialRolledDurationSeconds;
      nextSource = this._initialSourceLabel;
    } else {
      nextDuration = this.activeConfig.specificSeconds;
      nextSource = "Fixed";
    }

    this._beginCycle(nextCycle, nextDuration, nextSource, nowMs);
  };

  TimerEngine.prototype._setState = function (newState) {
    if (this.state !== newState) {
      this.state = newState;
      if (this.onStateChanged) {
        this.onStateChanged(newState);
      }
    }
  };

  global.CountdownTimerCore = {
    TimerEngine: TimerEngine,
    validateConfig: validateConfig,
    formatHMS: formatHMS,
    formatCompact: formatCompact,
    cryptoRandomIntInclusive: cryptoRandomIntInclusive
  };
})(typeof window !== "undefined" ? window : globalThis);
