import { useSyncExternalStore } from 'react'
import { Row, Segs } from '../components/SetKit'
import { useT } from '../i18n'
import { onPicked, pickedLevel, setLevel, type Level } from './level'

/** «Настройки → Вид»: сколько движения в лаунчере. */
export function MotionRow() {
  const t = useT()
  const level = useSyncExternalStore(onPicked, pickedLevel)
  return (
    <Row title={t('Анимации')} keys="анимации движение переходы вкладки скорость плавность полные спокойные выключены">
      <Segs<Level>
        value={level}
        options={[
          ['full', t('Полные')],
          ['calm', t('Спокойные')],
          ['off', t('Выключены')],
        ]}
        onPick={setLevel}
      />
    </Row>
  )
}
