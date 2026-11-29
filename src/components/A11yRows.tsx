import { useEffect, useState } from 'react'
import { Block, Group, Row, Segs, Toggle } from './SetKit'
import { TEXT_SCALES, useA11y, type TextScale } from '../lib/a11y'
import { usefulScales, windowBox } from '../lib/uiZoom'
import { useT } from '../i18n'

const fitting = (): TextScale[] => {
  const { w, h } = windowBox()
  return usefulScales(w, h)
}

/** Sizes that change something in this window; the rest wait for a bigger one. */
function useFittingScales(): TextScale[] {
  const [list, setList] = useState(fitting)
  useEffect(() => {
    const read = () => setList((old) => (String(old) === String(fitting()) ? old : fitting()))
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return list
}

export function A11yRows() {
  const t = useT()
  const scale = useA11y((s) => s.scale)
  const contrast = useA11y((s) => s.contrast)
  const fits = useFittingScales()
  return (
    <Block keys="доступность размер текста шрифт масштаб контраст зрение">
      <Group title={t('Доступность')}>
        <Row title={t('Размер интерфейса')} keys="размер текста шрифт крупнее масштаб зрение доступность">
          <Segs<TextScale>
            value={scale}
            options={TEXT_SCALES.map((s) => [s, s + '%'] as [TextScale, string])}
            onPick={(v) => useA11y.getState().setScale(v)}
            disabled={(v) => !fits.includes(v)}
          />
        </Row>
        <Row title={t('Высокий контраст')} keys="контраст зрение яркий текст доступность">
          <Toggle label={t('Высокий контраст')} on={contrast} onChange={() => useA11y.getState().setContrast(!contrast)} />
        </Row>
      </Group>
    </Block>
  )
}
