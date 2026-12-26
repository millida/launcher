import type { ImgHTMLAttributes } from 'react'
import { useVariantPreview } from '../lib/variantArt'

/** Картинка вещи по адресу каталога: из сборки, а чёрная вещь — осветлённой. Голый адрес каталога в картинку не ставить (itemPicOnly.test.ts). */
export function ItemPic({ src, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string | null | undefined }) {
  const url = useVariantPreview(src)
  return url ? <img alt="" draggable={false} {...rest} src={url} /> : null
}
