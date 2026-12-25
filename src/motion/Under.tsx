import { Component, type ReactNode } from 'react'
import { motionLevel } from './level'
import { after, glide, settle } from './play'

const FADE_OUT_MS = 110

/** Видим ли элемент по-настоящему: спрятанная под страницей лента место в вёрстке хранит, но на экране её нет. */
export const onScreen = (el: HTMLElement): boolean => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : !!el.offsetParent)

/**
 * Лента под открытой страницей. Гаснет на том же месте, где стояла, и остаётся готовой: вёрстка и картинки целы, поэтому
 * «Назад» показывает её в том же кадре. Класс, а не функция: место ленты нужно снять до того, как React вставит страницу.
 */
export class Under extends Component<{ off: boolean; className?: string; children: ReactNode }> {
  private el: HTMLDivElement | null = null
  private stop: (() => void) | null = null

  getSnapshotBeforeUpdate(was: { off: boolean }): DOMRect | null {
    return this.props.off && !was.off && this.el ? this.el.getBoundingClientRect() : null
  }

  componentDidUpdate(was: { off: boolean }, _: unknown, at: DOMRect | null) {
    const el = this.el
    if (!el || was.off === this.props.off) return
    if (!this.props.off) return this.show()
    if (!at) return
    el.style.position = 'absolute'
    const box = el.offsetParent?.getBoundingClientRect()
    // Прокрутку в ноль поставит родитель: его эффект идёт следом.
    const y = document.querySelector('.content')?.scrollTop ?? 0
    Object.assign(el.style, {
      top: at.top - (box?.top ?? 0) - y + 'px',
      left: at.left - (box?.left ?? 0) + 'px',
      width: at.width + 'px',
      height: Math.max(0, window.innerHeight - at.top) + 'px',
      overflow: 'hidden',
      pointerEvents: 'none',
    })
    const hide = () => {
      settle(el)
      el.classList.add('mo-under')
    }
    if (motionLevel() === 'off') return hide()
    void glide(el, { o: 0 }, { from: { o: 1 }, ms: FADE_OUT_MS, hold: true })
    this.stop = after(FADE_OUT_MS, hide)
  }

  componentWillUnmount() {
    this.stop?.()
  }

  private show() {
    this.stop?.()
    this.stop = null
    const el = this.el!
    settle(el)
    el.classList.remove('mo-under')
    el.removeAttribute('style')
  }

  render() {
    return (
      <div ref={(el) => void (this.el = el)} className={this.props.className}>
        {this.props.children}
      </div>
    )
  }
}
