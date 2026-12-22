import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { playLive, type LiveIssue } from '../web/src/liveStream.ts'

/** iPhone 자체 재생(HLS)을 흉내 낸 영상. hls.js 경로는 실제 브라우저에서 확인합니다. */
class FakeVideo extends EventTarget {
  loads = 0
  plays = 0
  paused = true
  ended = false
  seeking = false
  error: object | null = null
  readyState = 0
  currentTime = 0
  duration = Infinity
  edge = 0
  seekable = { length: 1, end: () => this.edge }
  canPlayType = () => 'maybe'
  removeAttribute() {}
  load() {}
  set src(_: string) {
    this.loads++
    this.paused = true
    this.readyState = 0
    this.error = null
  }
  fire(name: string) {
    this.dispatchEvent(new Event(name))
  }
  start() {
    this.readyState = 4
    this.fire('loadedmetadata')
    this.fire('loadeddata')
    this.fire('canplay')
  }
  async play() {
    this.plays++
    this.paused = false
    this.fire('play')
    this.fire('playing')
  }
  pause() {
    if (this.paused) return
    this.paused = true
    this.fire('pause')
  }
  fail() {
    this.error = {}
    this.readyState = 0
    this.fire('error')
    this.pause()
  }
}
function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 })
  t.mock.method(Math, 'random', () => 0)
  t.after(() => live.stop())
  const net = { onLine: true }
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const win = new EventTarget()
  for (const [key, value] of Object.entries({ navigator: net, document: doc, window: win })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const video = new FakeVideo()
  let issue: LiveIssue = ''
  const live = playLive(video as unknown as HTMLVideoElement, 'https://a.test/x.m3u8', (x) => (issue = x))
  /** 1초씩 진행합니다. 재생 중이면 영상과 실시간 위치가 함께 흐릅니다. */
  const run = (seconds: number, moving = true) => {
    for (let i = 0; i < seconds; i++) {
      video.edge++
      if (moving && !video.paused && video.readyState >= 3) video.currentTime++
      t.mock.timers.tick(1000)
    }
  }
  const hide = (hidden: boolean) => {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  const online = (on: boolean) => {
    net.onLine = on
    win.dispatchEvent(new Event(on ? 'online' : 'offline'))
  }
  return { video, live, run, hide, online, issue: () => issue }
}

test('첫 화면이 15초 안에 안 뜨면 안내 없이 한 번 더 불러온다', (t) => {
  const { video, run, issue } = setup(t)
  run(14)
  assert.equal(video.loads, 1)
  run(3)
  assert.equal(video.loads, 2)
  assert.equal(issue(), '')
  video.start()
  assert.equal(video.paused, false)
  run(60)
  assert.equal(video.loads, 2)
})

test('오류가 이어지면 간격을 늘려 계속 재시도하고 다시 재생되면 안내를 지운다', (t) => {
  const { video, run, issue } = setup(t)
  video.start()
  const waits = [1, 2, 5, 10, 15, 15, 15]
  waits.forEach((wait, i) => {
    video.fail()
    run(wait - 1)
    assert.equal(video.loads, i + 1)
    run(1)
    assert.equal(video.loads, i + 2)
  })
  assert.equal(issue(), 'retry')
  video.start()
  assert.equal(issue(), '')
  run(11)
  video.fail()
  run(1)
  assert.equal(video.loads, waits.length + 2)
})

test('통신이 끊긴 동안 기다리다가 돌아오는 즉시 다시 불러온다', (t) => {
  const { video, run, online, issue } = setup(t)
  video.start()
  run(5)
  online(false)
  video.fail()
  run(60)
  assert.equal(video.loads, 1)
  assert.equal(issue(), 'offline')
  online(true)
  assert.equal(video.loads, 2)
  video.start()
  assert.equal(issue(), '')
})

test('오류 없이 멈춘 화면은 통신 복귀나 20초 뒤에 다시 불러온다', (t) => {
  const { video, run, online } = setup(t)
  video.start()
  run(5)
  video.readyState = 2
  run(5, false)
  online(true)
  assert.equal(video.loads, 2)
  video.start()
  run(5)
  video.readyState = 2
  run(20, false)
  assert.equal(video.loads, 2)
  run(1, false)
  assert.equal(video.loads, 3)
})

test('8초 넘게 뒤처진 상태가 10초 이어지면 지금 장면으로 건너뛴다', (t) => {
  const { video, run } = setup(t)
  video.start()
  video.edge = 100
  video.currentTime = 93
  run(30)
  assert.equal(video.edge - video.currentTime, 7)
  video.currentTime -= 5
  run(9)
  assert.equal(video.edge - video.currentTime, 12)
  run(1)
  assert.equal(video.edge - video.currentTime, 0)
  assert.equal(video.loads, 1)
})

test('녹화 영상처럼 길이가 정해진 재생은 건너뛰지 않는다', (t) => {
  const { video, run } = setup(t)
  video.start()
  video.duration = 600
  video.edge = 600
  run(30)
  assert.equal(video.currentTime, 30)
})

test('다른 앱에서 돌아오면 이어 재생하고 바로 지금 장면으로 맞춘다', (t) => {
  const { video, run, hide } = setup(t)
  video.start()
  run(5)
  video.pause()
  hide(true)
  run(60)
  hide(false)
  assert.equal(video.paused, false)
  run(1)
  assert.equal(video.edge - video.currentTime, 0)
})

test('시청자가 직접 멈춘 방송은 자동으로 재생하지 않는다', (t) => {
  const { video, run, hide, online } = setup(t)
  video.start()
  run(5)
  video.pause()
  run(5)
  hide(true)
  run(5)
  hide(false)
  online(true)
  run(5)
  video.fail()
  run(60)
  assert.equal(video.paused, true)
  assert.equal(video.loads, 1)
  void video.play()
  assert.equal(video.loads, 2)
})

test('창을 닫으면 재시도와 감시를 멈춘다', (t) => {
  const { video, live, run, online } = setup(t)
  video.start()
  video.fail()
  live.stop()
  run(60)
  online(true)
  assert.equal(video.loads, 1)
})
