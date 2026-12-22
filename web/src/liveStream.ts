import type HlsPlayer from 'hls.js'

/** 자체 동시 송출(HLS) 재생을 유지하는 기준값. 실제 방송을 보며 조정합니다. */
export const LIVE = {
  firstFrame: 15000, // 첫 화면을 기다리는 시간. 넘으면 안내 없이 한 번 더 불러옵니다.
  retry: [1000, 2000, 5000, 10000, 15000], // 자동 재시도 간격. 마지막 값을 계속 씁니다.
  behind: 8, // 정상 재생 위치보다 이만큼(초) 더 늦으면 뒤처진 것으로 봅니다.
  behindFor: 10, // 뒤처진 상태가 이만큼(초) 이어지면 지금 장면으로 건너뜁니다.
  frozen: 20, // iPhone 자체 재생이 오류 없이 이만큼(초) 멈추면 다시 불러옵니다.
  healthy: 10, // 이만큼(초) 이어서 재생되면 재시도 횟수를 처음으로 되돌립니다.
}
export type LiveIssue = '' | 'retry' | 'offline' | 'unsupported'

export function playLive(video: HTMLVideoElement, url: string, show: (issue: LiveIssue) => void) {
  let hls: HlsPlayer | null = null,
    stopped = false,
    unsupported = false,
    round = 0, // 늦게 끝난 이전 불러오기를 구분합니다.
    loadedAt = 0,
    ready = false,
    attempts = 0,
    parked = false, // 통신 복귀나 시청자의 재생을 기다리는 중
    timer: ReturnType<typeof setTimeout> | undefined,
    first: ReturnType<typeof setTimeout> | undefined
  let held = false, // 시청자가 직접 멈춤
    pausedAt = 0,
    hiddenAt = 0
  let last = 0,
    moving = 0,
    stuck = 0,
    late = 0,
    hurry = 0

  const clear = () => {
    clearTimeout(timer)
    timer = undefined
    parked = false
  }
  const drop = () => {
    clearTimeout(first)
    hls?.destroy()
    hls = null
  }
  const native = () => {
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      return
    }
    unsupported = true
    clearTimeout(first)
    show('unsupported')
  }
  async function load() {
    clear()
    drop()
    const mine = ++round
    ready = false
    last = moving = stuck = late = 0
    loadedAt = Date.now()
    first = setTimeout(lost, LIVE.firstFrame)
    if (!window.MediaSource) return native()
    try {
      const { default: Hls } = await import('hls.js')
      if (stopped || mine !== round) return
      if (!Hls.isSupported()) return native()
      const player = new Hls({ enableWorker: false, maxBufferLength: 18 })
      hls = player
      player.on(Hls.Events.ERROR, (_, event) => {
        if (event.fatal && hls === player) lost(event.type === Hls.ErrorTypes.NETWORK_ERROR)
      })
      player.loadSource(url)
      player.attachMedia(video)
    } catch {
      if (!stopped && mine === round) lost()
    }
  }
  /** 연결이 끊겼을 때. 통신 오류의 첫 재시도는 받아 둔 영상을 살린 채 이어 받습니다. */
  function lost(network: unknown = false) {
    if (stopped || unsupported || timer || parked) return
    clearTimeout(first)
    const resume = network === true && ready && attempts === 0
    const wait = LIVE.retry[Math.min(attempts, LIVE.retry.length - 1)]
    attempts++
    if (attempts > 1 && video.readyState < 3) show(navigator.onLine ? 'retry' : 'offline')
    // 시청자가 한꺼번에 다시 접속하지 않도록 간격을 조금씩 다르게 합니다.
    timer = setTimeout(() => {
      timer = undefined
      if (!navigator.onLine || held) {
        parked = true
        if (!held && video.readyState < 3) show('offline')
      } else if (resume && hls) hls.startLoad()
      else void load()
    }, wait * (1 + Math.random() * 0.3))
  }
  const again = () => {
    if (unsupported) return
    attempts = 0
    held = false
    void load()
  }
  const started = () => {
    ready = true
    clearTimeout(first)
    if (!timer && !parked) show('')
  }
  const onMeta = () => {
    // 절전 모드 iPhone은 재생을 누르기 전까지 첫 화면을 받지 않습니다.
    if (!hls) started()
  }
  const onReadyToPlay = () => {
    // 자체 재생은 다시 불러온 뒤 자동 재생이 걸리지 않을 때가 있습니다.
    if (video.paused && !held && !document.hidden) void video.play().catch(() => {})
  }
  const onError = () => {
    if (video.error) lost()
  }
  const onPause = () => {
    // 자체 재생은 오류가 나면 스스로 멈춥니다. 시청자가 멈춘 것으로 보지 않습니다.
    if (video.error) return
    pausedAt = Date.now()
    held = !(document.hidden && pausedAt - hiddenAt < 1000)
  }
  const onPlay = () => {
    held = false
    if (parked && navigator.onLine) again()
  }
  /** 통신이 돌아왔거나 다른 앱에서 돌아온 순간 */
  const wake = () => {
    if (stopped || unsupported || document.hidden || !navigator.onLine || held) return
    hurry = LIVE.behindFor
    if (timer || parked) return again()
    if (Date.now() - loadedAt < 1000) return
    if (ready && !video.ended && !video.paused && video.readyState < 3) return again()
    if (video.paused && ready && !video.ended) void video.play().catch(() => {})
  }
  const onOnline = () => {
    if (!ready && !stopped && !unsupported && !held && Date.now() - loadedAt >= 1000) again()
    else wake()
  }
  const onVisible = () => {
    if (!document.hidden) return wake()
    hiddenAt = Date.now()
    // 앱을 옮길 때 브라우저가 멈춘 것은 시청자가 멈춘 것으로 보지 않습니다.
    if (hiddenAt - pausedAt < 1000) held = false
  }
  const livePosition = () => {
    if (hls) return hls.latestLevelDetails?.live ? hls.liveSyncPosition : null
    const { seekable, duration } = video
    return duration === Infinity && seekable.length ? seekable.end(seekable.length - 1) : null
  }
  const watch = setInterval(() => {
    if (!ready || video.paused || video.seeking || video.ended) {
      moving = stuck = late = 0
      last = video.currentTime
      return
    }
    if (video.currentTime !== last) {
      stuck = 0
      if (++moving >= LIVE.healthy && !timer) attempts = 0
    } else {
      moving = 0
      stuck++
      if (!navigator.onLine && stuck >= 3) show('offline')
      if (!hls && stuck >= LIVE.frozen) lost()
    }
    last = video.currentTime
    const edge = livePosition()
    late = edge !== null && video.readyState >= 3 && edge - last > LIVE.behind ? late + 1 : 0
    if (edge !== null && late && (hurry || late >= LIVE.behindFor)) {
      late = hurry = 0
      video.currentTime = edge
    }
    if (hurry) hurry--
  }, 1000)

  const events: [keyof HTMLMediaElementEventMap, () => void][] = [
    ['loadedmetadata', onMeta],
    ['loadeddata', started],
    ['playing', started],
    ['canplay', onReadyToPlay],
    ['error', onError],
    ['pause', onPause],
    ['play', onPlay],
  ]
  for (const [name, run] of events) video.addEventListener(name, run)
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisible)
  void load()

  return {
    again,
    stop() {
      stopped = true
      clear()
      clearInterval(watch)
      for (const [name, run] of events) video.removeEventListener(name, run)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      drop()
      video.pause()
      video.removeAttribute('src')
      video.load()
    },
  }
}
