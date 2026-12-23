/**
 * Chronos Web - リアルタイム時計 JavaScript
 */

(function () {
  'use strict';

  // --- 状態管理 ---
  const state = {
    is24Hour: true,
    showMillis: true,
    blinkColon: true,
    chimeEnabled: false,
    lastChimedHour: -1,
    activeTab: 'digital',
    theme: 'midnight'
  };

  // --- localStorage の安全な読み書き ---
  // 保存値は改ざんされ得るため、許可リスト/形式チェックを通った値のみ採用する
  const ALLOWED_THEMES = ['midnight', 'cyber', 'aurora', 'light'];
  const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

  function safeGetItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null; // ストレージ無効環境でも動作継続
    }
  }
  function safeSetItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) { /* 保存できなくても動作継続 */ }
  }
  function safeRemoveItem(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) { /* noop */ }
  }
  function sanitizeTheme(value) {
    return ALLOWED_THEMES.includes(value) ? value : 'midnight';
  }
  function sanitizeTime(value, fallback) {
    return (typeof value === 'string' && TIME_PATTERN.test(value)) ? value : fallback;
  }

  state.theme = sanitizeTheme(safeGetItem('chronos_theme'));

  // --- DOM要素 ---
  const elements = {
    // テーマ・設定
    themeSelect: document.getElementById('theme-select'),
    btnChime: document.getElementById('btn-chime'),
    chimeIcon: document.getElementById('chime-icon'),
    btnFullscreen: document.getElementById('btn-fullscreen'),
    toggle24h: document.getElementById('toggle-24h'),
    toggleMillis: document.getElementById('toggle-millis'),
    toggleBlinking: document.getElementById('toggle-blinking'),
    navTabs: document.querySelectorAll('.nav-tab'),
    tabPanels: document.querySelectorAll('.tab-panel'),

    // デジタル時計
    dateDisplay: document.getElementById('date-display'),
    warekiDisplay: document.getElementById('wareki-display'),
    weekNumber: document.getElementById('week-number'),
    hours: document.getElementById('hours'),
    minutes: document.getElementById('minutes'),
    seconds: document.getElementById('seconds'),
    millis: document.getElementById('millis'),
    timeSeps: document.querySelectorAll('.time-sep'),
    ampmIndicator: document.getElementById('ampm-indicator'),
    dayProgressBar: document.getElementById('day-progress-bar'),
    dayProgressText: document.getElementById('day-progress-text'),
    hourProgressBar: document.getElementById('hour-progress-bar'),
    hourProgressText: document.getElementById('hour-progress-text'),
    yearProgressBar: document.getElementById('year-progress-bar'),
    yearProgressText: document.getElementById('year-progress-text'),

    // アナログ時計
    dialMarks: document.getElementById('dial-marks'),
    handHour: document.getElementById('hand-hour'),
    handMin: document.getElementById('hand-min'),
    handSec: document.getElementById('hand-sec'),
    analogDigitalSub: document.getElementById('analog-digital-sub'),
    analogDateSub: document.getElementById('analog-date-sub'),

    // 世界時計
    worldClockGrid: document.getElementById('world-clock-grid'),

    // ストップウォッチ
    swDisplay: document.getElementById('sw-display'),
    btnSwStart: document.getElementById('btn-sw-start'),
    btnSwLap: document.getElementById('btn-sw-lap'),
    btnSwReset: document.getElementById('btn-sw-reset'),
    swLapList: document.getElementById('sw-lap-list'),

    // タイマー
    timerDisplay: document.getElementById('timer-display'),
    btnTimerStart: document.getElementById('btn-timer-start'),
    btnTimerReset: document.getElementById('btn-timer-reset'),
    timerPresets: document.querySelectorAll('.preset-btn'),

    // デイリーカウントダウン (正午 / 定時 / 終電)
    targetTimeNoon: document.getElementById('target-time-noon'),
    targetTimeWork: document.getElementById('target-time-work'),
    targetTimeTrain: document.getElementById('target-time-train'),
    btnResetTargets: document.getElementById('btn-reset-targets'),

    cardNoon: document.getElementById('card-noon'),
    cdNoonTime: document.getElementById('cd-noon-time'),
    cdNoonStatus: document.getElementById('cd-noon-status'),
    cdNoonProgress: document.getElementById('cd-noon-progress'),
    cdNoonPct: document.getElementById('cd-noon-pct'),

    cardWork: document.getElementById('card-work'),
    cdWorkTime: document.getElementById('cd-work-time'),
    cdWorkStatus: document.getElementById('cd-work-status'),
    cdWorkProgress: document.getElementById('cd-work-progress'),
    cdWorkPct: document.getElementById('cd-work-pct'),

    cardTrain: document.getElementById('card-train'),
    cdTrainTime: document.getElementById('cd-train-time'),
    cdTrainStatus: document.getElementById('cd-train-status'),
    cdTrainProgress: document.getElementById('cd-train-progress'),
    cdTrainPct: document.getElementById('cd-train-pct'),

    // フッター
    batteryDisplay: document.getElementById('footer-battery'),
    onlineDisplay: document.getElementById('footer-online'),
    footerNtpDrift: document.getElementById('footer-ntp-drift'),

    // NTP時刻同期
    btnNtpStatus: document.getElementById('btn-ntp-status'),
    ntpDot: document.getElementById('ntp-dot'),
    ntpHeaderText: document.getElementById('ntp-header-text'),
    ntpBadge: document.getElementById('ntp-badge'),
    ntpModal: document.getElementById('ntp-modal'),
    btnCloseNtpModal: document.getElementById('btn-close-ntp-modal'),
    btnManualSync: document.getElementById('btn-manual-sync'),
    ntpModalStatus: document.getElementById('ntp-modal-status'),
    ntpModalServer: document.getElementById('ntp-modal-server'),
    ntpModalOffset: document.getElementById('ntp-modal-offset'),
    ntpModalRtt: document.getElementById('ntp-modal-rtt'),
    ntpModalLastSync: document.getElementById('ntp-modal-last-sync')
  };

  // --- NTP時刻同期管理 (NICT / Cloudflare Stratum 1) ---
  const ntpState = {
    offsetMs: 0,
    status: 'syncing', // 'synced' | 'syncing' | 'warn'
    lastSyncTime: null,
    rttMs: 0,
    serverName: 'NICT (日本標準時)',
    isSyncing: false
  };

  function getAccurateTime() {
    return new Date(Date.now() + ntpState.offsetMs);
  }

  // NICT 日本標準時公式JSONエンドポイント & Cloudflare Stratum 1
  const ntpEndpoints = [
    { name: 'NICT (日本標準時 ntp-a1)', url: 'https://3fe5a5f690efc790d4764f1c528a4ebb89fa4168.nict.go.jp/cgi-bin/json', type: 'nict' },
    { name: 'NICT (日本標準時 ntp-a11)', url: 'https://67495dde3b39c2991829589f0101ab7a035eecf5.nict.go.jp/cgi-bin/json', type: 'nict' },
    { name: 'NICT (日本標準時 ntp-a12)', url: 'https://08a08e3a6edef4ba7a0c055a42d8e1ba2597f2b5.nict.go.jp/cgi-bin/json', type: 'nict' },
    { name: 'Cloudflare Stratum 1 NTS', url: 'https://cloudflare.com/cdn-cgi/trace', type: 'cloudflare' }
  ];

  const MAX_NTP_OFFSET_MS = 24 * 60 * 60 * 1000;

  function updateNtpUI(status) {
    ntpState.status = status;

    if (elements.ntpDot) {
      elements.ntpDot.className = 'ntp-dot';
      if (status === 'synced') elements.ntpDot.classList.add('dot-synced');
      else if (status === 'syncing') elements.ntpDot.classList.add('dot-syncing');
      else elements.ntpDot.classList.add('dot-warn');
    }

    const offsetSec = (ntpState.offsetMs / 1000).toFixed(2);
    const sign = ntpState.offsetMs > 0 ? '+' : '';
    const offsetStr = `${sign}${offsetSec}s`;

    if (elements.ntpHeaderText) {
      if (status === 'synced') {
        elements.ntpHeaderText.textContent = `NTP ${offsetStr}`;
      } else if (status === 'syncing') {
        elements.ntpHeaderText.textContent = '同期中...';
      } else {
        elements.ntpHeaderText.textContent = '端末時計';
      }
    }

    if (elements.ntpBadge) {
      if (status === 'synced') {
        elements.ntpBadge.textContent = `📡 NTP同期済 (${sign}${ntpState.offsetMs}ms / ${ntpState.serverName.split(' ')[0]})`;
        elements.ntpBadge.title = `NTP補正: ${sign}${ntpState.offsetMs}ms, RTT: ${ntpState.rttMs}ms (クリックして詳細)`;
      } else if (status === 'syncing') {
        elements.ntpBadge.textContent = '📡 NTP同期中...';
      } else {
        elements.ntpBadge.textContent = '📡 端末内蔵時計 (オフライン)';
      }
    }

    if (elements.footerNtpDrift) {
      elements.footerNtpDrift.textContent = status === 'synced'
        ? `NTP補正: ${sign}${ntpState.offsetMs}ms (${ntpState.serverName})`
        : 'NTP補正: 未同期 (ローカル時刻)';
    }

    // モーダル内更新
    if (elements.ntpModalStatus) {
      elements.ntpModalStatus.textContent = status === 'synced' ? '✅ 良好 (高精度同期中)' : (status === 'syncing' ? '⏳ 計測・同期中...' : '⚠️ 未同期 (ローカル時計使用)');
      elements.ntpModalStatus.style.color = status === 'synced' ? '#4ade80' : (status === 'syncing' ? '#38bdf8' : '#f59e0b');
    }
    if (elements.ntpModalServer) elements.ntpModalServer.textContent = ntpState.serverName;
    if (elements.ntpModalOffset) {
      elements.ntpModalOffset.textContent = `${sign}${ntpState.offsetMs} ms (${sign}${offsetSec} 秒)`;
    }
    if (elements.ntpModalRtt) elements.ntpModalRtt.textContent = `${ntpState.rttMs} ms`;
    if (elements.ntpModalLastSync) {
      elements.ntpModalLastSync.textContent = ntpState.lastSyncTime
        ? ntpState.lastSyncTime.toLocaleTimeString('ja-JP')
        : '--:--:--';
    }
  }

  async function syncWithNTP() {
    if (ntpState.isSyncing) return;
    ntpState.isSyncing = true;
    updateNtpUI('syncing');

    const samples = [];

    for (const ep of ntpEndpoints) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      try {

        const t0 = performance.now();
        const it = Date.now();

        const fetchUrl = ep.type === 'nict'
          ? `${ep.url}?${it / 1000}`
          : `${ep.url}?_t=${it}`;

        const response = await fetch(fetchUrl, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        const t1 = performance.now();
        const rt = Date.now();
        const rtt = t1 - t0;

        if (!response.ok) continue;

        let st = 0;
        if (ep.type === 'nict') {
          const json = await response.json();
          if (json && typeof json.st === 'number' && Number.isFinite(json.st)) {
            st = json.st * 1000;
          }
        } else if (ep.type === 'cloudflare') {
          const text = (await response.text()).slice(0, 4096);
          const match = text.match(/^ts=(\d{9,11}(\.\d+)?)$/m);
          if (match) {
            st = parseFloat(match[1]) * 1000;
          }
        }

        if (Number.isFinite(st) && st > 0) {
          // SNTP オフセット計算式: offset = st - (it + rt) / 2
          const offset = st - (it + rt) / 2;
          // 異常値 (±24時間超) は改ざん・不正応答とみなして破棄
          if (!Number.isFinite(offset) || Math.abs(offset) > MAX_NTP_OFFSET_MS) continue;
          samples.push({
            server: ep.name,
            offset,
            rtt,
            st
          });
        }
      } catch (err) {
        // スキップ
      } finally {
        clearTimeout(timeoutId);
      }
    }

    ntpState.isSyncing = false;

    if (samples.length > 0) {
      // 往復遅延(RTT)が最も小さいサンプルを採用
      samples.sort((a, b) => a.rtt - b.rtt);
      const best = samples[0];

      ntpState.offsetMs = Math.round(best.offset);
      ntpState.rttMs = Math.round(best.rtt);
      ntpState.serverName = best.server;
      ntpState.lastSyncTime = new Date();
      updateNtpUI('synced');
    } else {
      updateNtpUI('warn');
    }
  }

  function initNtp() {
    const openModal = () => {
      if (elements.ntpModal) elements.ntpModal.hidden = false;
      updateNtpUI(ntpState.status);
    };
    const closeModal = () => {
      if (elements.ntpModal) elements.ntpModal.hidden = true;
    };

    elements.btnNtpStatus?.addEventListener('click', openModal);
    elements.ntpBadge?.addEventListener('click', openModal);
    elements.btnCloseNtpModal?.addEventListener('click', closeModal);
    elements.ntpModal?.addEventListener('click', (e) => {
      if (e.target === elements.ntpModal) closeModal();
    });

    elements.btnManualSync?.addEventListener('click', async () => {
      elements.btnManualSync.disabled = true;
      elements.btnManualSync.textContent = '同期中...';
      await syncWithNTP();
      elements.btnManualSync.disabled = false;
      elements.btnManualSync.textContent = '🔄 今すぐ再同期';
    });

    // 初回同期実行
    syncWithNTP();

    // 5分毎の定期同期
    setInterval(syncWithNTP, 5 * 60 * 1000);

    // オンライン復旧時の同期
    window.addEventListener('online', syncWithNTP);
  }

  // --- 和暦計算 ---
  function getWareki(date) {
    const year = date.getFullYear();
    if (year >= 2019) {
      const reiwaYear = year - 2018;
      return reiwaYear === 1 ? '令和元年' : `令和${reiwaYear}年`;
    } else if (year >= 1989) {
      const heiseiYear = year - 1988;
      return heiseiYear === 1 ? '平成元年' : `平成${heiseiYear}年`;
    }
    return `${year}年`;
  }

  // --- ISO週番号計算 ---
  function getWeekNumber(date) {
    const target = new Date(date.valueOf());
    const dayNr = (date.getDay() + 6) % 7;
    target.setDate(target.getDate() - dayNr + 3);
    const firstThursday = target.valueOf();
    target.setMonth(0, 1);
    if (target.getDay() !== 4) {
      target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
    }
    const weekNum = 1 + Math.ceil((firstThursday - target) / 604800000);
    return `第${weekNum}週`;
  }

  // --- Web Audio API による時報チャイム ---
  let audioCtx = null;
  function playChime(freq = 880, duration = 0.8) {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {
      console.warn('Audio play error:', e);
    }
  }

  function playHourlyChime() {
    // 2音の優しいチャイム
    playChime(659.25, 0.4); // E5
    setTimeout(() => playChime(880, 1.2), 350); // A5
  }

  // --- アナログ時計の盤面目盛り生成 ---
  function initAnalogDial() {
    elements.dialMarks.replaceChildren();
    // 60個の目盛り
    for (let i = 0; i < 60; i++) {
      const mark = document.createElement('div');
      mark.className = 'dial-mark' + (i % 5 === 0 ? ' major' : '');
      mark.style.transform = `rotate(${i * 6}deg)`;
      elements.dialMarks.appendChild(mark);
    }

    // 12個の数字
    for (let i = 1; i <= 12; i++) {
      const num = document.createElement('div');
      num.className = 'dial-number';
      num.textContent = i;
      const angle = i * 30;
      num.style.transform = `rotate(${angle}deg)`;
      elements.dialMarks.appendChild(num);
    }
  }

  // --- デジタル時計 & アナログ時計更新 ---
  const dayNames = ['日', '月', '火', '水', '木', '金', '土'];

  function updateClock() {
    const now = getAccurateTime();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const date = now.getDate();
    const day = now.getDay();
    const rawHours = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();
    const millis = now.getMilliseconds();

    // 時報チェック (正時 00分00秒)
    if (state.chimeEnabled && minutes === 0 && seconds === 0 && state.lastChimedHour !== rawHours) {
      state.lastChimedHour = rawHours;
      playHourlyChime();
    }

    // 日付表示
    elements.dateDisplay.textContent = `${year}年${month}月${date}日 (${dayNames[day]}曜日)`;
    elements.warekiDisplay.textContent = getWareki(now);
    elements.weekNumber.textContent = getWeekNumber(now);

    // 12H / 24H 変換
    let displayHours = rawHours;
    if (!state.is24Hour) {
      displayHours = rawHours % 12 || 12;
      elements.ampmIndicator.textContent = rawHours >= 12 ? 'PM' : 'AM';
    } else {
      elements.ampmIndicator.textContent = '24H';
    }

    // 時間テキスト更新
    elements.hours.textContent = String(displayHours).padStart(2, '0');
    elements.minutes.textContent = String(minutes).padStart(2, '0');
    elements.seconds.textContent = String(seconds).padStart(2, '0');

    if (state.showMillis) {
      elements.millis.style.display = 'inline-block';
      elements.millis.textContent = '.' + String(millis).padStart(3, '0');
    } else {
      elements.millis.style.display = 'none';
    }

    // コロン点滅 (0.5秒周期)
    if (state.blinkColon) {
      const isBlink = millis >= 500;
      elements.timeSeps.forEach(sep => {
        if (isBlink) sep.classList.add('blink');
        else sep.classList.remove('blink');
      });
    } else {
      elements.timeSeps.forEach(sep => sep.classList.remove('blink'));
    }

    // 進捗率の計算
    // 1. 今日の進行率
    const secPassedToday = rawHours * 3600 + minutes * 60 + seconds;
    const dayPercent = ((secPassedToday / 86400) * 100).toFixed(1);
    elements.dayProgressBar.style.width = `${dayPercent}%`;
    elements.dayProgressText.textContent = `${dayPercent}% (${String(rawHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')})`;

    // 2. 1時間の進行率
    const hourPercent = (((minutes * 60 + seconds) / 3600) * 100).toFixed(1);
    elements.hourProgressBar.style.width = `${hourPercent}%`;
    elements.hourProgressText.textContent = `${hourPercent}%`;

    // 3. 今年の進行率
    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year + 1, 0, 1);
    const yearPercent = (((now - startOfYear) / (endOfYear - startOfYear)) * 100).toFixed(2);
    elements.yearProgressBar.style.width = `${yearPercent}%`;
    elements.yearProgressText.textContent = `${yearPercent}%`;

    // アナログ時計の針の角度 (滑らかなスイープ動作)
    const secDeg = (seconds + millis / 1000) * 6; // 360 / 60 = 6deg
    const minDeg = (minutes + seconds / 60) * 6;
    const hourDeg = ((rawHours % 12) + minutes / 60 + seconds / 3600) * 30; // 360 / 12 = 30deg

    elements.handSec.style.transform = `rotate(${secDeg}deg)`;
    elements.handMin.style.transform = `rotate(${minDeg}deg)`;
    elements.handHour.style.transform = `rotate(${hourDeg}deg)`;

    // アナログ時計カード内のサブテキスト
    elements.analogDigitalSub.textContent = `${String(rawHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    elements.analogDateSub.textContent = `${year}年${month}月${date}日 (${dayNames[day]})`;

    // デイリーカウントダウン更新
    updateCountdowns(now);

    // 次のフレーム更新
    requestAnimationFrame(updateClock);
  }

  // --- デイリー目標カウントダウン (正午 / 定時 / 終電) ---
  const defaultTargets = {
    noon: '12:00',
    work: '18:00',
    train: '23:30'
  };

  const targetTimes = {
    noon: sanitizeTime(safeGetItem('cd_target_noon'), defaultTargets.noon),
    work: sanitizeTime(safeGetItem('cd_target_work'), defaultTargets.work),
    train: sanitizeTime(safeGetItem('cd_target_train'), defaultTargets.train)
  };

  function initCountdowns() {
    if (elements.targetTimeNoon) elements.targetTimeNoon.value = targetTimes.noon;
    if (elements.targetTimeWork) elements.targetTimeWork.value = targetTimes.work;
    if (elements.targetTimeTrain) elements.targetTimeTrain.value = targetTimes.train;

    elements.targetTimeNoon?.addEventListener('change', (e) => {
      targetTimes.noon = sanitizeTime(e.target.value, defaultTargets.noon);
      safeSetItem('cd_target_noon', targetTimes.noon);
    });
    elements.targetTimeWork?.addEventListener('change', (e) => {
      targetTimes.work = sanitizeTime(e.target.value, defaultTargets.work);
      safeSetItem('cd_target_work', targetTimes.work);
    });
    elements.targetTimeTrain?.addEventListener('change', (e) => {
      targetTimes.train = sanitizeTime(e.target.value, defaultTargets.train);
      safeSetItem('cd_target_train', targetTimes.train);
    });

    elements.btnResetTargets?.addEventListener('click', () => {
      targetTimes.noon = defaultTargets.noon;
      targetTimes.work = defaultTargets.work;
      targetTimes.train = defaultTargets.train;
      safeRemoveItem('cd_target_noon');
      safeRemoveItem('cd_target_work');
      safeRemoveItem('cd_target_train');
      if (elements.targetTimeNoon) elements.targetTimeNoon.value = defaultTargets.noon;
      if (elements.targetTimeWork) elements.targetTimeWork.value = defaultTargets.work;
      if (elements.targetTimeTrain) elements.targetTimeTrain.value = defaultTargets.train;
    });
  }

  function parseTargetTimeToDate(timeStr, baseDate) {
    const [h, m] = sanitizeTime(timeStr, '00:00').split(':').map(Number);
    const target = new Date(baseDate);
    target.setHours(h, m, 0, 0);
    return target;
  }

  function formatRemainingTime(ms) {
    if (ms <= 0) return '00:00:00';
    const totalSec = Math.floor(ms / 1000);
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function updateCountdowns(now) {
    if (!elements.cardNoon) return;

    // 1. 正午 (12:00)
    const noonTarget = parseTargetTimeToDate(targetTimes.noon, now);
    const diffNoon = noonTarget - now;
    if (diffNoon > 0) {
      elements.cardNoon.classList.remove('target-passed');
      elements.cdNoonTime.textContent = formatRemainingTime(diffNoon);
      elements.cdNoonTime.classList.remove('passed-digits');
      const startMorning = new Date(now);
      startMorning.setHours(9, 0, 0, 0);
      const totalMorningMs = Math.max(1000, noonTarget - startMorning);
      const passed = Math.max(0, now - startMorning);
      const pct = Math.min(100, Math.max(0, (passed / totalMorningMs) * 100)).toFixed(1);
      elements.cdNoonProgress.style.width = `${pct}%`;
      elements.cdNoonPct.textContent = `${pct}%`;
      if (now < startMorning) {
        elements.cdNoonStatus.textContent = '🍱 9:00出社前です';
      } else {
        elements.cdNoonStatus.textContent = '🍱 もう少しでランチタイムです！';
      }
    } else {
      elements.cardNoon.classList.add('target-passed');
      const passedMins = Math.floor(Math.abs(diffNoon) / 60000);
      if (passedMins < 60) {
        elements.cdNoonTime.textContent = 'ランチタイム中！ 🎉';
        elements.cdNoonStatus.textContent = 'お昼休みを満喫してください ✨';
      } else {
        elements.cdNoonTime.textContent = '正午を通過済み';
        elements.cdNoonStatus.textContent = `正午から ${Math.floor(passedMins / 60)}時間${passedMins % 60}分 経過`;
      }
      elements.cdNoonTime.classList.add('passed-digits');
      elements.cdNoonProgress.style.width = '100%';
      elements.cdNoonPct.textContent = '100%';
    }

    // 2. 定時 (18:00)
    const workTarget = parseTargetTimeToDate(targetTimes.work, now);
    const diffWork = workTarget - now;
    if (diffWork > 0) {
      elements.cardWork.classList.remove('target-passed');
      elements.cdWorkTime.textContent = formatRemainingTime(diffWork);
      elements.cdWorkTime.classList.remove('passed-digits');
      const startWork = new Date(now);
      startWork.setHours(9, 0, 0, 0);
      const totalWorkMs = Math.max(1000, workTarget - startWork);
      const passedWork = Math.max(0, now - startWork);
      const workPct = Math.min(100, Math.max(0, (passedWork / totalWorkMs) * 100)).toFixed(1);
      elements.cdWorkProgress.style.width = `${workPct}%`;
      elements.cdWorkPct.textContent = `${workPct}%`;
      if (now < startWork) {
        elements.cdWorkStatus.textContent = '💼 9:00出社前です。本日もよろしくお願いします！';
      } else {
        elements.cdWorkStatus.textContent = '💼 今日も一日お疲れ様です！業務終了まであと少し';
      }
    } else {
      elements.cardWork.classList.add('target-passed');
      elements.cdWorkTime.textContent = '定時達成！ ✨';
      elements.cdWorkTime.classList.add('passed-digits');
      const passedWorkMins = Math.floor(Math.abs(diffWork) / 60000);
      elements.cdWorkStatus.textContent = `定時から ${Math.floor(passedWorkMins / 60)}時間${passedWorkMins % 60}分 経過（本日もお疲れ様でした）`;
      elements.cdWorkProgress.style.width = '100%';
      elements.cdWorkPct.textContent = '100%';
    }

    // 3. 終電 (23:30)
    const trainTarget = parseTargetTimeToDate(targetTimes.train, now);
    const diffTrain = trainTarget - now;
    if (diffTrain > 0) {
      elements.cardTrain.classList.remove('target-passed');
      elements.cdTrainTime.textContent = formatRemainingTime(diffTrain);
      elements.cdTrainTime.classList.remove('passed-digits');
      const startTrain = new Date(now);
      startTrain.setHours(0, 0, 0, 0);
      const totalTrainMs = Math.max(1000, trainTarget - startTrain);
      const passedTrain = Math.max(0, now - startTrain);
      const trainPct = Math.min(100, Math.max(0, (passedTrain / totalTrainMs) * 100)).toFixed(1);
      elements.cdTrainProgress.style.width = `${trainPct}%`;
      elements.cdTrainPct.textContent = `${trainPct}%`;

      const remainingMins = Math.floor(diffTrain / 60000);
      if (remainingMins <= 30) {
        const strong = document.createElement('strong');
        strong.className = 'cd-status-urgent';
        strong.textContent = '⚠️ 残り30分を切りました！お早めに帰路へ 🏃‍♂️';
        elements.cdTrainStatus.replaceChildren(strong);
      } else if (remainingMins <= 60) {
        elements.cdTrainStatus.textContent = '⚠️ 終電まで残り1時間を切りました';
      } else {
        elements.cdTrainStatus.textContent = '🚃 終電に乗り遅れないようお気をつけください';
      }
    } else {
      elements.cardTrain.classList.add('target-passed');
      elements.cdTrainTime.textContent = '本日の終電発車 🏁';
      elements.cdTrainTime.classList.add('passed-digits');
      elements.cdTrainStatus.textContent = '本日の終電時刻を過ぎました。ご安全に！';
      elements.cdTrainProgress.style.width = '100%';
      elements.cdTrainPct.textContent = '100%';
    }
  }

  // --- 世界時計 ---
  const worldCities = [
    { name: '東京 (Tokyo)', flag: '🇯🇵', tz: 'Asia/Tokyo' },
    { name: 'ニューヨーク (New York)', flag: '🇺🇸', tz: 'America/New_York' },
    { name: 'ロンドン (London)', flag: '🇬🇧', tz: 'Europe/London' },
    { name: 'パリ (Paris)', flag: '🇫🇷', tz: 'Europe/Paris' },
    { name: 'シドニー (Sydney)', flag: '🇦🇺', tz: 'Australia/Sydney' },
    { name: 'シンガポール (Singapore)', flag: '🇸🇬', tz: 'Asia/Singapore' },
    { name: 'ホノルル (Honolulu)', flag: '🌺', tz: 'Pacific/Honolulu' },
    { name: 'UTC (協定世界時)', flag: '🌐', tz: 'UTC' }
  ];

  function initWorldClock() {
    elements.worldClockGrid.replaceChildren();
    worldCities.forEach(city => {
      const card = document.createElement('div');
      card.className = 'world-card';
      card.id = `city-${city.tz.replace('/', '-')}`;
      const safeId = city.tz.replace('/', '-');
      const el = (tag, className, text, id) => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text;
        if (id) node.id = id;
        return node;
      };
      const header = el('div', 'world-card-header', '');
      const info = el('div', 'world-city-info', '');
      info.append(el('span', 'world-city-flag', city.flag), el('span', 'world-city-name', city.name));
      header.append(info, el('span', 'world-day-night', '☀️', `icon-${safeId}`));
      card.append(
        header,
        el('div', 'world-diff-badge', '時差計算中...', `diff-${safeId}`),
        el('div', 'world-time', '00:00:00', `time-${safeId}`),
        el('div', 'world-date', '----/--/--', `date-${safeId}`)
      );
      elements.worldClockGrid.appendChild(card);
    });
    updateWorldClock();
    setInterval(updateWorldClock, 1000);
  }

  function updateWorldClock() {
    const now = getAccurateTime();
    worldCities.forEach(city => {
      try {
        const timeFormatter = new Intl.DateTimeFormat('ja-JP', {
          timeZone: city.tz,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
        const dateFormatter = new Intl.DateTimeFormat('ja-JP', {
          timeZone: city.tz,
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          weekday: 'short'
        });
        const hourFormatter = new Intl.DateTimeFormat('ja-JP', {
          timeZone: city.tz,
          hour: 'numeric',
          hour12: false
        });

        const safeId = city.tz.replace('/', '-');
        const timeEl = document.getElementById(`time-${safeId}`);
        const dateEl = document.getElementById(`date-${safeId}`);
        const iconEl = document.getElementById(`icon-${safeId}`);
        const diffEl = document.getElementById(`diff-${safeId}`);

        if (timeEl) timeEl.textContent = timeFormatter.format(now);
        if (dateEl) dateEl.textContent = dateFormatter.format(now);

        const currentHour = parseInt(hourFormatter.format(now), 10);
        const isNight = currentHour < 6 || currentHour >= 18;
        if (iconEl) iconEl.textContent = isNight ? '🌙' : '☀️';

        // 時差計算 (日本との時差)
        const jstDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
        const cityDate = new Date(now.toLocaleString('en-US', { timeZone: city.tz }));
        const diffHours = Math.round((cityDate - jstDate) / (1000 * 60 * 60));
        let diffStr = '日本と同じ時刻';
        if (diffHours > 0) diffStr = `日本より +${diffHours}時間進んでいます`;
        else if (diffHours < 0) diffStr = `日本より ${diffHours}時間遅れています`;

        if (diffEl) diffEl.textContent = diffStr;
      } catch (err) {
        console.error(err);
      }
    });
  }

  // --- ストップウォッチ ---
  let swRunning = false;
  let swStartTime = 0;
  let swElapsedTime = 0;
  let swInterval = null;
  let swLaps = [];

  function formatSwTime(ms) {
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const centisec = Math.floor((ms % 1000) / 10);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(centisec).padStart(2, '0')}`;
  }

  elements.btnSwStart.addEventListener('click', () => {
    if (!swRunning) {
      swRunning = true;
      swStartTime = Date.now() - swElapsedTime;
      swInterval = setInterval(() => {
        swElapsedTime = Date.now() - swStartTime;
        elements.swDisplay.textContent = formatSwTime(swElapsedTime);
      }, 30);
      elements.btnSwStart.textContent = '停止';
      elements.btnSwStart.classList.replace('btn-primary', 'btn-secondary');
      elements.btnSwLap.disabled = false;
      elements.btnSwReset.disabled = true;
    } else {
      swRunning = false;
      clearInterval(swInterval);
      elements.btnSwStart.textContent = '再開';
      elements.btnSwStart.classList.replace('btn-secondary', 'btn-primary');
      elements.btnSwLap.disabled = true;
      elements.btnSwReset.disabled = false;
    }
  });

  elements.btnSwLap.addEventListener('click', () => {
    if (!swRunning) return;
    const lapTime = swElapsedTime;
    swLaps.unshift(lapTime);
    renderLaps();
  });

  elements.btnSwReset.addEventListener('click', () => {
    swRunning = false;
    clearInterval(swInterval);
    swElapsedTime = 0;
    swLaps = [];
    elements.swDisplay.textContent = '00:00:00.00';
    elements.btnSwStart.textContent = 'スタート';
    elements.btnSwStart.classList.remove('btn-secondary');
    elements.btnSwStart.classList.add('btn-primary');
    elements.btnSwLap.disabled = true;
    elements.btnSwReset.disabled = true;
    renderLaps();
  });

  function renderLaps() {
    elements.swLapList.replaceChildren();
    swLaps.forEach((lap, idx) => {
      const li = document.createElement('li');
      li.className = 'lap-item';
      const label = document.createElement('span');
      label.textContent = `ラップ ${swLaps.length - idx}`;
      const time = document.createElement('span');
      time.textContent = formatSwTime(lap);
      li.append(label, time);
      elements.swLapList.appendChild(li);
    });
  }

  // --- カウントダウンタイマー ---
  let timerDuration = 180; // 3分デフォルト
  let timerRemaining = 180;
  let timerRunning = false;
  let timerInterval = null;

  function formatTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateTimerDisplay() {
    elements.timerDisplay.textContent = formatTimer(timerRemaining);
  }

  elements.timerPresets.forEach(btn => {
    btn.addEventListener('click', () => {
      if (timerRunning) return;
      timerDuration = parseInt(btn.dataset.sec, 10);
      timerRemaining = timerDuration;
      updateTimerDisplay();
    });
  });

  elements.btnTimerStart.addEventListener('click', () => {
    if (!timerRunning) {
      if (timerRemaining <= 0) timerRemaining = timerDuration;
      timerRunning = true;
      elements.btnTimerStart.textContent = '一時停止';
      elements.btnTimerStart.classList.replace('btn-primary', 'btn-secondary');

      timerInterval = setInterval(() => {
        timerRemaining--;
        updateTimerDisplay();
        if (timerRemaining <= 0) {
          clearInterval(timerInterval);
          timerRunning = false;
          elements.btnTimerStart.textContent = 'スタート';
          elements.btnTimerStart.classList.replace('btn-secondary', 'btn-primary');
          // アラーム音
          playChime(523.25, 0.5);
          setTimeout(() => playChime(659.25, 0.5), 200);
          setTimeout(() => playChime(783.99, 1.2), 400);
          alert('⏰ タイマーが終了しました！');
        }
      }, 1000);
    } else {
      timerRunning = false;
      clearInterval(timerInterval);
      elements.btnTimerStart.textContent = '再開';
      elements.btnTimerStart.classList.replace('btn-secondary', 'btn-primary');
    }
  });

  elements.btnTimerReset.addEventListener('click', () => {
    timerRunning = false;
    clearInterval(timerInterval);
    timerRemaining = timerDuration;
    elements.btnTimerStart.textContent = 'スタート';
    elements.btnTimerStart.classList.replace('btn-secondary', 'btn-primary');
    updateTimerDisplay();
  });

  // --- タブ切り替え ---
  elements.navTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const tabTarget = tab.dataset.tab;
      elements.navTabs.forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      elements.tabPanels.forEach(p => p.classList.remove('active'));

      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      const targetPanel = document.getElementById(`tab-${tabTarget}`);
      if (targetPanel) targetPanel.classList.add('active');
      state.activeTab = tabTarget;
    });
  });

  // --- 設定イベント ---
  elements.toggle24h.addEventListener('change', (e) => {
    state.is24Hour = e.target.checked;
  });

  elements.toggleMillis.addEventListener('change', (e) => {
    state.showMillis = e.target.checked;
  });

  elements.toggleBlinking.addEventListener('change', (e) => {
    state.blinkColon = e.target.checked;
  });

  elements.themeSelect.value = state.theme;
  document.body.setAttribute('data-theme', state.theme);
  elements.themeSelect.addEventListener('change', (e) => {
    state.theme = sanitizeTheme(e.target.value);
    document.body.setAttribute('data-theme', state.theme);
    safeSetItem('chronos_theme', state.theme);
  });

  elements.btnChime.addEventListener('click', () => {
    state.chimeEnabled = !state.chimeEnabled;
    elements.chimeIcon.textContent = state.chimeEnabled ? '🔔' : '🔕';
    elements.btnChime.style.background = state.chimeEnabled ? 'var(--accent-color)' : '';
    elements.btnChime.title = state.chimeEnabled ? '時報音: ON (毎正時にチャイムが鳴ります)' : '時報音: OFF';
    if (state.chimeEnabled) {
      playHourlyChime();
    }
  });

  // --- 全画面表示切替 ---
  elements.btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => console.log(err));
    } else {
      document.exitFullscreen().catch(err => console.log(err));
    }
  });

  // --- バッテリー & オンラインステータス ---
  if ('getBattery' in navigator) {
    navigator.getBattery().then(battery => {
      function updateBattery() {
        const level = Math.round(battery.level * 100);
        const charging = battery.charging ? ' (充電中)' : '';
        elements.batteryDisplay.textContent = `バッテリー: ${level}%${charging}`;
      }
      updateBattery();
      battery.addEventListener('levelchange', updateBattery);
      battery.addEventListener('chargingchange', updateBattery);
    }).catch(() => {
      elements.batteryDisplay.style.display = 'none';
    });
  } else {
    elements.batteryDisplay.style.display = 'none';
  }

  window.addEventListener('online', () => elements.onlineDisplay.textContent = 'オンライン');
  window.addEventListener('offline', () => elements.onlineDisplay.textContent = 'オフライン');

  // --- 初期化実行 ---
  initAnalogDial();
  initWorldClock();
  initCountdowns();
  initNtp();
  updateTimerDisplay();
  requestAnimationFrame(updateClock);
})();
