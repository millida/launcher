import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { scrollRoot } from '../../lib/scrollRoot'
import { useT } from '../../i18n'
import { useShopTab } from '../../state/shopTab'
import { useDaily } from '../../state/daily'
import { ladderOf } from '../daily/streak'
import { useNextPass } from '../daily/NextPass'
import { placeIn } from './placeIn'
import { jumpTo, useSectionSpy } from './shopJump'
import { catAnchor, ITEM_CATEGORIES, SHOP_ANCHORS, SKIN_ANCHORS } from './wardrobeLayout'
import '../../styles/pixel/wardrobe-bar.css'

// Заливные 24px-глифы общего кита Millida (Remix Icon 4.9.1).
const GLYPHS = {
  cases: 'M3 10H21V20.0044C21 20.5543 20.5551 21 20.0066 21H3.9934C3.44476 21 3 20.5552 3 20.0044V10ZM9 12V14H15V12H9ZM2 3.99981C2 3.44763 2.45531 3 2.9918 3H21.0082C21.556 3 22 3.44372 22 3.99981V8H2V3.99981Z', // archive-fill
  sets: 'M15.0049 2.00281C17.214 2.00281 19.0049 3.79367 19.0049 6.00281C19.0049 6.73184 18.8098 7.41532 18.4691 8.00392L23.0049 8.00281V10.0028H21.0049V20.0028C21.0049 20.5551 20.5572 21.0028 20.0049 21.0028H4.00488C3.4526 21.0028 3.00488 20.5551 3.00488 20.0028V10.0028H1.00488V8.00281L5.54065 8.00392C5.19992 7.41532 5.00488 6.73184 5.00488 6.00281C5.00488 3.79367 6.79574 2.00281 9.00488 2.00281C10.2001 2.00281 11.2729 2.52702 12.0058 3.35807C12.7369 2.52702 13.8097 2.00281 15.0049 2.00281ZM13.0049 10.0028H11.0049V20.0028H13.0049V10.0028ZM9.00488 4.00281C7.90031 4.00281 7.00488 4.89824 7.00488 6.00281C7.00488 7.05717 7.82076 7.92097 8.85562 7.99732L9.00488 8.00281H11.0049V6.00281C11.0049 5.00116 10.2686 4.1715 9.30766 4.02558L9.15415 4.00829L9.00488 4.00281ZM15.0049 4.00281C13.9505 4.00281 13.0867 4.81869 13.0104 5.85355L13.0049 6.00281V8.00281H15.0049C16.0592 8.00281 16.923 7.18693 16.9994 6.15207L17.0049 6.00281C17.0049 4.89824 16.1095 4.00281 15.0049 4.00281Z', // gift-fill
  rubies: 'M19.4668 8.69379L19.7134 8.12811C20.1529 7.11947 20.9445 6.31641 21.9323 5.87708L22.6919 5.53922C23.1027 5.35653 23.1027 4.75881 22.6919 4.57612L21.9748 4.25714C20.9616 3.80651 20.1558 2.97373 19.7238 1.93083L19.4706 1.31953C19.2942 0.893489 18.7058 0.893489 18.5293 1.31953L18.2761 1.93083C17.8442 2.97373 17.0384 3.80651 16.0252 4.25714L15.308 4.57612C14.8973 4.75881 14.8973 5.35653 15.308 5.53922L16.0677 5.87708C17.0555 6.31641 17.8471 7.11947 18.2866 8.12811L18.5331 8.69379C18.7136 9.10792 19.2864 9.10792 19.4668 8.69379ZM13.3869 6.33879C13.661 6.77254 14.0357 7.09305 14.5111 7.30032L15.0764 7.54679C15.6466 7.79534 16.054 8.19476 16.2987 8.74505L16.6365 9.5047C17.364 11.1416 19.5284 11.3993 20.709 10.2787L20.8 10.4C21.0867 10.7822 21.0629 11.3138 20.7433 11.669L11.7433 21.669C11.5537 21.8797 11.2835 22 11 22C10.7165 22 10.4464 21.8797 10.2567 21.669L1.25671 11.669C0.937093 11.3138 0.913337 10.7822 1.2 10.4L4.2 6.4C4.38886 6.14819 4.68525 6 5 6H13.2063C13.2571 6.1157 13.3173 6.22863 13.3869 6.33879Z', // diamond-fill
  plus: 'M2.00488 19H22.0049V21H2.00488V19ZM2.00488 5L7.00488 8L12.0049 2L17.0049 8L22.0049 5V17H2.00488V5Z', // vip-crown-fill
  cape: 'M2 3H21.1384C21.4146 3 21.6385 3.22386 21.6385 3.5C21.6385 3.58701 21.6157 3.67252 21.5725 3.74807L18 10L21.5725 16.2519C21.7095 16.4917 21.6262 16.7971 21.3865 16.9341C21.3109 16.9773 21.2254 17 21.1384 17H4V22H2V3Z', // flag-2-fill
  wings: 'M21 1.99669C6 1.99669 4 15.9967 3 21.9967C3.66667 21.9967 4.33275 21.9967 4.99824 21.9967C5.66421 18.6636 7.33146 16.8303 10 16.4967C14 15.9967 17 12.4967 18 9.49669L16.5 8.49669C16.8333 8.16336 17.1667 7.83002 17.5 7.49669C18.5 6.49669 19.5042 4.99669 21 1.99669Z', // quill-pen-fill
  hat: 'M12 2 0 9 12 16 22 10.1667V17.5H24V9L12 2ZM3.99902 13.4905V18.0001C5.82344 20.429 8.72812 22.0001 11.9998 22.0001 15.2714 22.0001 18.1761 20.429 20.0005 18.0001L20.0001 13.4913 12.0003 18.1579 3.99902 13.4905Z', // graduation-cap-fill
  body: 'M20.998 3C21.5503 3 21.998 3.44772 21.998 4V11C21.998 11.5523 21.5503 12 20.998 12H18.997L18.998 20C18.998 20.5523 18.5503 21 17.998 21H5.99805C5.44576 21 4.99805 20.5523 4.99805 20L4.99705 11.999L2.99805 12C2.44576 12 1.99805 11.5523 1.99805 11V4C1.99805 3.44772 2.44576 3 2.99805 3H8.99805C8.99805 4.65685 10.3412 6 11.998 6C13.6549 6 14.998 4.65685 14.998 3H20.998Z', // t-shirt-2-fill
  back: 'M15 3C15.5523 3 16 3.44772 16 4V6H21C21.5523 6 22 6.44772 22 7V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V7C2 6.44772 2.44772 6 3 6H8V4C8 3.44772 8.44772 3 9 3H15ZM8 8H6V19H8V8ZM18 8H16V19H18V8ZM14 5H10V6H14V5Z', // suitcase-fill
  pet: 'M17.5 2C19.9853 2 22 4.01472 22 6.5C22 7.85621 21.4001 9.07229 20.4511 9.89732C20.8061 10.8644 21 11.9096 21 13C21 17.9706 16.9706 22 12 22C7.02944 22 3 17.9706 3 13C3 11.9096 3.19392 10.8644 3.54916 9.8972C2.59995 9.07229 2 7.85621 2 6.5C2 4.01472 4.01472 2 6.5 2C8.12553 2 9.54976 2.86189 10.3406 4.15362C10.8774 4.05251 11.4326 4 12 4C12.5674 4 13.1226 4.05251 13.6609 4.15294C14.4502 2.86189 15.8745 2 17.5 2ZM10 13H8C8 15.2091 9.79086 17 12 17C14.2091 17 16 15.2091 16 13H14C14 14.1046 13.1046 15 12 15C10.8954 15 10 14.1046 10 13Z', // bear-smile-fill
  emote: 'M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM8 13C8 15.2091 9.79086 17 12 17C14.2091 17 16 15.2091 16 13H8ZM8 11C8.82843 11 9.5 10.3284 9.5 9.5C9.5 8.67157 8.82843 8 8 8C7.17157 8 6.5 8.67157 6.5 9.5C6.5 10.3284 7.17157 11 8 11ZM16 11C16.8284 11 17.5 10.3284 17.5 9.5C17.5 8.67157 16.8284 8 16 8C15.1716 8 14.5 8.67157 14.5 9.5C14.5 10.3284 15.1716 11 16 11Z', // emotion-fill
  kill: 'M18 18V21C18 21.5523 17.5523 22 17 22H7C6.44772 22 6 21.5523 6 21V18H3C2.44772 18 2 17.5523 2 17V12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12V17C22 17.5523 21.5523 18 21 18H18ZM7.5 14C8.32843 14 9 13.3284 9 12.5C9 11.6716 8.32843 11 7.5 11C6.67157 11 6 11.6716 6 12.5C6 13.3284 6.67157 14 7.5 14ZM16.5 14C17.3284 14 18 13.3284 18 12.5C18 11.6716 17.3284 11 16.5 11C15.6716 11 15 11.6716 15 12.5C15 13.3284 15.6716 14 16.5 14Z', // skull-fill
  fx: 'M17.0007 1.20825 18.3195 3.68108 20.7923 4.99992 18.3195 6.31876 17.0007 8.79159 15.6818 6.31876 13.209 4.99992 15.6818 3.68108 17.0007 1.20825ZM8.00065 4.33325 10.6673 9.33325 15.6673 11.9999 10.6673 14.6666 8.00065 19.6666 5.33398 14.6666.333984 11.9999 5.33398 9.33325 8.00065 4.33325ZM19.6673 16.3333 18.0007 13.2083 16.334 16.3333 13.209 17.9999 16.334 19.6666 18.0007 22.7916 19.6673 19.6666 22.7923 17.9999 19.6673 16.3333Z', // sparkling-2-fill
  search: 'M12 14V22H4C4 17.5817 7.58172 14 12 14ZM12 13C8.685 13 6 10.315 6 7C6 3.685 8.685 1 12 1C15.315 1 18 3.685 18 7C18 10.315 15.315 13 12 13ZM21.4462 20.032L22.9497 21.5355L21.5355 22.9497L20.032 21.4462C19.4365 21.7981 18.7418 22 18 22C15.7909 22 14 20.2091 14 18C14 15.7909 15.7909 14 18 14C20.2091 14 22 15.7909 22 18C22 18.7418 21.7981 19.4365 21.4462 20.032ZM18 20C19.1046 20 20 19.1046 20 18C20 16.8954 19.1046 16 18 16C16.8954 16 16 16.8954 16 18C16 19.1046 16.8954 20 18 20Z', // user-search-fill
  close: 'M11.9997 10.5865L16.9495 5.63672L18.3637 7.05093L13.4139 12.0007L18.3637 16.9504L16.9495 18.3646L11.9997 13.4149L7.04996 18.3646L5.63574 16.9504L10.5855 12.0007L5.63574 7.05093L7.04996 5.63672L11.9997 10.5865Z', // close-fill
  down: 'M12 16L6 10H18L12 16Z', // arrow-down-s-fill
  left: 'M8 12L14 6V18L8 12Z', // arrow-left-s-fill
  right: 'M16 12L10 18V6L16 12Z', // arrow-right-s-fill
  mine: 'M3 4.99509C3 3.89323 3.89262 3 4.99509 3H19.0049C20.1068 3 21 3.89262 21 4.99509V19.0049C21 20.1068 20.1074 21 19.0049 21H4.99509C3.89323 21 3 20.1074 3 19.0049V4.99509ZM6.35687 18H17.8475C16.5825 16.1865 14.4809 15 12.1022 15C9.72344 15 7.62182 16.1865 6.35687 18ZM12 13C13.933 13 15.5 11.433 15.5 9.5C15.5 7.567 13.933 6 12 6C10.067 6 8.5 7.567 8.5 9.5C8.5 11.433 10.067 13 12 13Z', // account-box-fill
  new: 'M17.0007 1.20825 18.3195 3.68108 20.7923 4.99992 18.3195 6.31876 17.0007 8.79159 15.6818 6.31876 13.209 4.99992 15.6818 3.68108 17.0007 1.20825ZM8.00065 4.33325 10.6673 9.33325 15.6673 11.9999 10.6673 14.6666 8.00065 19.6666 5.33398 14.6666.333984 11.9999 5.33398 9.33325 8.00065 4.33325ZM19.6673 16.3333 18.0007 13.2083 16.334 16.3333 13.209 17.9999 16.334 19.6666 18.0007 22.7916 19.6673 19.6666 22.7923 17.9999 19.6673 16.3333Z', // sparkling-2-fill
  top: 'M13.0049 16.9409V19.0027H18.0049V21.0027H6.00488V19.0027H11.0049V16.9409C7.05857 16.4488 4.00488 13.0824 4.00488 9.00275V3.00275H20.0049V9.00275C20.0049 13.0824 16.9512 16.4488 13.0049 16.9409ZM1.00488 5.00275H3.00488V9.00275H1.00488V5.00275ZM21.0049 5.00275H23.0049V9.00275H21.0049V5.00275Z', // trophy-fill
  calendar: 'M17 3H21C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H7V1H9V3H15V1H17V3ZM4 9V19H20V9H4ZM6 11H8V13H6V11ZM11 11H13V13H11V11ZM16 11H18V13H16V11Z', // calendar-2-fill
  pass: 'M12 7C16.4183 7 20 10.5817 20 15C20 19.4183 16.4183 23 12 23C7.58172 23 4 19.4183 4 15C4 10.5817 7.58172 7 12 7ZM12 10.5L10.6775 13.1797L7.72025 13.6094L9.86012 15.6953L9.35497 18.6406L12 17.25L14.645 18.6406L14.1399 15.6953L16.2798 13.6094L13.3225 13.1797L12 10.5ZM18 2V5L16.6366 6.13755C15.5305 5.5577 14.3025 5.17884 13.0011 5.04951L13 2H18ZM11 2L11.0009 5.04951C9.70083 5.17884 8.47188 5.55773 7.36573 6.13748L6 5V2H11Z', // medal-fill
  random: 'M10.9979 1.58018C11.6178 1.22132 12.3822 1.22132 13.0021 1.58018L20.5021 5.92229C21.1197 6.27987 21.5 6.93946 21.5 7.65314V16.3469C21.5 17.0606 21.1197 17.7202 20.5021 18.0778L13.0021 22.4199C12.3822 22.7788 11.6178 22.7788 10.9979 22.4199L3.49793 18.0778C2.88029 17.7202 2.5 17.0606 2.5 16.3469V7.65314C2.5 6.93946 2.88029 6.27987 3.49793 5.92229L10.9979 1.58018ZM5.25052 8.09243C4.91718 7.89945 4.5 8.13997 4.5 8.52514V15.1938C4.5 15.9075 4.88029 16.5671 5.49793 16.9247L11.2495 20.2545C11.5828 20.4475 12 20.207 12 19.8218V13.1531C12 12.4395 11.6197 11.7799 11.0021 11.4223L5.25052 8.09243ZM15.7681 5.51719C15.2898 5.24106 14.5143 5.24106 14.036 5.51719C13.5577 5.79332 13.5577 6.24101 14.036 6.51713C14.5143 6.79326 15.2898 6.79326 15.7681 6.51713C16.2464 6.24101 16.2464 5.79332 15.7681 5.51719ZM9.96825 5.51723C9.48995 5.2411 8.71447 5.2411 8.23617 5.51723C7.75787 5.79335 7.75787 6.24104 8.23617 6.51717C8.71447 6.7933 9.48995 6.7933 9.96825 6.51717C10.4466 6.24104 10.4466 5.79335 9.96825 5.51723ZM16.9925 15.8452C17.5903 15.5 18.0749 14.6605 18.075 13.9702C18.075 13.2798 17.5904 13 16.9926 13.3452C16.3948 13.6904 15.9101 14.5299 15.9101 15.2202C15.9101 15.9106 16.3947 16.1904 16.9925 15.8452ZM6.3662 12.2003C6.84448 12.4765 7.2322 12.2526 7.23218 11.7003C7.23216 11.148 6.84442 10.4765 6.36614 10.2003C5.88785 9.92414 5.50014 10.148 5.50016 10.7003C5.50018 11.2526 5.88792 11.9241 6.3662 12.2003ZM10.6951 17.6982C10.6951 18.2505 10.3074 18.4743 9.82909 18.1981C9.35081 17.922 8.96307 17.2504 8.96305 16.6981C8.96303 16.1458 9.35074 15.922 9.82903 16.1981C10.3073 16.4743 10.6951 17.1459 10.6951 17.6982ZM7.23218 15.6993C7.2322 16.2516 6.84448 16.4755 6.3662 16.1993C5.88792 15.9232 5.50018 15.2516 5.50016 14.6993C5.50014 14.147 5.88785 13.9232 6.36614 14.1993C6.84442 14.4755 7.23216 15.1471 7.23218 15.6993ZM10.6946 13.6998C10.6946 14.2521 10.3069 14.476 9.8286 14.1998C9.35032 13.9236 8.96258 13.2521 8.96256 12.6998C8.96254 12.1475 9.35026 11.9237 9.82854 12.1998C10.3068 12.476 10.6946 13.1476 10.6946 13.6998Z', // dice-fill
  find: 'M18.031 16.6168L22.3137 20.8995L20.8995 22.3137L16.6168 18.031C15.0769 19.263 13.124 20 11 20C6.032 20 2 15.968 2 11C2 6.032 6.032 2 11 2C15.968 2 20 6.032 20 11C20 13.124 19.263 15.0769 18.031 16.6168Z', // search-fill
  shopTab: 'M22 20V22H2V20H3V13.2422C1.79401 12.435 1 11.0602 1 9.5C1 8.67286 1.22443 7.87621 1.63322 7.19746L4.3453 2.5C4.52393 2.1906 4.85406 2 5.21132 2H18.7887C19.1459 2 19.4761 2.1906 19.6547 2.5L22.3575 7.18172C22.7756 7.87621 23 8.67286 23 9.5C23 11.0602 22.206 12.435 21 13.2422V20H22ZM5.78865 4L3.35598 8.21321C3.12409 8.59843 3 9.0389 3 9.5C3 10.8807 4.11929 12 5.5 12C6.53096 12 7.44467 11.3703 7.82179 10.4295C8.1574 9.59223 9.3426 9.59223 9.67821 10.4295C10.0553 11.3703 10.969 12 12 12C13.031 12 13.9447 11.3703 14.3218 10.4295C14.6574 9.59223 15.8426 9.59223 16.1782 10.4295C16.5553 11.3703 17.469 12 18.5 12C19.8807 12 21 10.8807 21 9.5C21 9.0389 20.8759 8.59843 20.6347 8.19746L18.2113 4H5.78865Z', // store-2-fill
  mineTab: 'M3 13H21V21.0025C21 21.5534 20.5551 22 20.0066 22H3.9934C3.44476 22 3 21.5537 3 21.0025V13ZM3 2.99754C3 2.44662 3.44495 2 3.9934 2H20.0066C20.5552 2 21 2.44631 21 2.99754V11H3V2.99754ZM9 5V7H15V5H9ZM9 16V18H15V16H9Z', // archive-drawer-fill
  skinsTab: 'M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM7 12C7 14.7614 9.23858 17 12 17C14.7614 17 17 14.7614 17 12H15C15 13.6569 13.6569 15 12 15C10.3431 15 9 13.6569 9 12H7Z', // user-smile-fill
} as const

export type Glyph = keyof typeof GLYPHS
export function WardrobeIcon({ name }: { name: Glyph }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={GLYPHS[name]} /></svg>
}

export function WardrobeSearch({ value, onChange, label, track }: { value: string; onChange: (v: string) => void; label: string; track: string }) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="wd-find">
      <WardrobeIcon name="find" />
      <input ref={input} type="search" value={value} placeholder={label} aria-label={label}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          onChange('')
        }} />
      {value && <button type="button" className="wd-x" aria-label={t('Очистить')} data-track={track}
        onClick={() => { onChange(''); input.current?.focus() }}><WardrobeIcon name="close" /></button>}
      <span className="mk-px-ring" aria-hidden="true" />
    </div>
  )
}

function Chip({ name, icon, active, track, pick }: {
  name: string; icon: Glyph; active: boolean; track: string; pick: () => void
}) {
  return (
    <button type="button" className={'wd-b' + (active ? ' on' : '')}
      aria-current={active ? 'true' : undefined} data-track={track} data-sound="nav" onClick={pick}>
      <WardrobeIcon name={icon} /><span className="wd-label">{name}</span>
      <span className="mk-px-ring" aria-hidden="true" />
    </button>
  )
}

/**
 * Разделы одной строкой (владелец 20.12): не влезло — строка листается вбок колесом, свайпом тачпада
 * и перетаскиванием мышью. Колесо крутит строку, пока ей есть куда ехать, дальше — страницу: полоса стоит вне
 * ленты, поэтому прокрутку ленте передаём сами. Перетаскивание дальше 6 px не нажимает чип под курсором.
 */
function useRowScroll(ref: RefObject<HTMLDivElement | null>, slot: RefObject<HTMLElement | null>, home: HTMLElement | null, touch: () => void) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const page = (e: WheelEvent) => {
      const box = slot.current && scrollRoot(slot.current)
      if (box) box.scrollTop += e.deltaMode ? e.deltaY * 16 : e.deltaY
    }
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return touch()
      const max = el.scrollWidth - el.clientWidth
      if (max <= 1 || (e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return page(e)
      e.preventDefault()
      touch()
      el.scrollLeft += e.deltaMode ? e.deltaY * 16 : e.deltaY
    }
    let drag: { x: number; left: number; moved: boolean; id: number } | null = null
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || el.scrollWidth <= el.clientWidth + 1) return
      drag = { x: e.clientX, left: el.scrollLeft, moved: false, id: e.pointerId }
    }
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return
      const dx = e.clientX - drag.x
      if (!drag.moved && Math.abs(dx) < 6) return
      if (!drag.moved) el.setPointerCapture(e.pointerId)
      drag.moved = true
      touch()
      el.setAttribute('data-drag', '')
      el.scrollLeft = drag.left - dx
    }
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return
      const moved = drag.moved
      drag = null
      el.removeAttribute('data-drag')
      if (!moved) return
      el.releasePointerCapture?.(e.pointerId)
      const stop = (c: Event) => (c.stopPropagation(), c.preventDefault())
      el.addEventListener('click', stop, { capture: true, once: true })
      window.setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [ref, slot, home, touch])
}

/** Куда ещё можно листать строку: по этому рисуются стрелки по краям. */
function useRowEdges(ref: RefObject<HTMLDivElement | null>, key: string) {
  const [edges, setEdges] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const left = el.scrollLeft > 2
      const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 2
      setEdges((was) => (was.left === left && was.right === right ? was : { left, right }))
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    for (const c of el.children) ro.observe(c)
    el.addEventListener('scroll', read, { passive: true })
    return () => { ro.disconnect(); el.removeEventListener('scroll', read) }
  }, [ref, key])
  return edges
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Столько строка стоит, где её оставил игрок, прежде чем вернуться к текущему разделу. */
const HANDS_OFF = 2000

/**
 * Строка едет за лентой: кнопка текущего раздела плавно встаёт к середине. Пока игрок крутит строку сам, она его
 * слушается и возвращается через две секунды после последнего движения.
 */
function useRowFollow(ref: RefObject<HTMLDivElement | null>, index: number, key: string, tab: string) {
  const now = useRef(index)
  now.current = index
  const free = useRef({ from: 0, timer: 0 })
  const center = useCallback((behavior: ScrollBehavior) => {
    const el = ref.current
    const c = el?.children[now.current] as HTMLElement | undefined
    if (el && c) el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2, behavior: calm() ? 'instant' : behavior })
  }, [ref])
  const touch = useCallback(() => {
    const f = free.current
    f.from = performance.now() + HANDS_OFF
    window.clearTimeout(f.timer)
    f.timer = window.setTimeout(() => center('smooth'), HANDS_OFF)
  }, [center])
  const release = useCallback(() => {
    window.clearTimeout(free.current.timer)
    free.current.from = 0
  }, [])
  const row = useRef('')
  useLayoutEffect(() => {
    // Сменилась вкладка — строка сразу на месте, дальше она едет.
    const fresh = row.current !== tab + key
    if (fresh) release()
    if (index < 0 || performance.now() < free.current.from) return
    center(fresh ? 'instant' : 'smooth')
    if (key) row.current = tab + key
  }, [index, key, tab, center, release])
  useEffect(() => release, [release])
  return { touch, release }
}

/** Стрелки на клавиатуре: мышь над полосой — листают строку, фокус на кнопке — переходят к соседней. */
function useRowKeys(nav: RefObject<HTMLElement | null>, ref: RefObject<HTMLDivElement | null>, home: HTMLElement | null, touch: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!dir || !el || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const at = Array.from(el.children).indexOf(document.activeElement as Element)
      if (at < 0 && !nav.current?.matches(':hover')) return
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return
      e.preventDefault()
      touch()
      if (at < 0) return el.scrollBy({ left: dir * el.clientWidth * 0.4, behavior: calm() ? 'instant' : 'smooth' })
      const to = el.children[at + dir] as HTMLElement | undefined
      to?.focus({ preventScroll: true })
      if (to) el.scrollTo({ left: to.offsetLeft - (el.clientWidth - to.offsetWidth) / 2, behavior: calm() ? 'instant' : 'smooth' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [nav, ref, home, touch])
}

/**
 * Полоса разделов стоит под верхним рядом на любой прокрутке (владелец 23.12.2026: «она должна за мной следовать»).
 * Живёт рядом с верхней строкой, а не в ленте: липкая полоса внутри прокрутки на быстром колесе мелькала и теряла
 * подписи — движок не успевал дорисовать её вместе с лентой. В ленте остаётся пустое место `.wd-slot`.
 * Лента доехала до раздела — его кнопка горит, и строка сама подвозит её к середине. Нажал — лента едет к разделу.
 */
export function WardrobeBar({ guest = false }: { /** Без входа в ленте только вещи: сундуков, рубинов и наборов нет. */ guest?: boolean }) {
  const t = useT()
  const tab = useShopTab((s) => s.tab)
  const counts = useShopTab((s) => s.counts)
  const at = useShopTab((s) => s.at)

  // Декабрь: бонус дня в календаре, а батл-пас — следующий сезон, если служба прислала его клетки.
  const calendar = useDaily((s) => !!ladderOf(s.status))
  const next = useNextPass(calendar)
  const cats = ITEM_CATEGORIES.filter(({ id }) => tab === 'shop' || counts[id]).map(({ id, label }) => ({ id: catAnchor(id), icon: id as Glyph, label: label as string, track: 'wardrobe_cat_' + id }))
  const list = tab === 'skins'
    ? SKIN_ANCHORS.map(({ id, icon, label }) => ({ id, icon: icon as Glyph, label: label as string, track: 'wardrobe_skin_' + icon }))
    : tab === 'shop'
      ? [...(guest ? [] : SHOP_ANCHORS.filter(({ id }) => (id === 'shop-calendar' ? calendar : id !== 'shop-pass' || !calendar || !!next))).map(({ id, icon, label }) => ({ id, icon: icon as Glyph, label: label as string, track: 'wardrobe_jump_' + id })), ...cats]
      : cats
  const key = list.map(({ id }) => id).join()

  const nav = useRef<HTMLElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const [home, setHome] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => setHome(slot.current?.closest<HTMLElement>('.app') ?? null), [])
  // Полоса стоит вне прокрутки, поверх своего места в ленте (.wd-slot).
  useEffect(() => {
    const mark = slot.current
    const line = nav.current
    const feed = mark?.closest<HTMLElement>('.v8-shop-main')
    if (!home || !mark || !line || !feed || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const at = placeIn(mark, home)
      Object.assign(line.style, { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px' })
    })
    ro.observe(feed)
    ro.observe(home)
    return () => ro.disconnect()
  }, [home])
  const live = home ? key : ''
  // The feed is cut lower under the bar (19-v8-shop.css).
  useLayoutEffect(() => {
    const app = home?.closest('.app')
    app?.classList.add('has-wd')
    return () => app?.classList.remove('has-wd')
  }, [home])
  const { touch, release } = useRowFollow(chips, list.findIndex(({ id }) => id === at), live, tab)
  useRowScroll(chips, slot, home, touch)
  useRowKeys(nav, chips, home, touch)
  useSectionSpy(nav, live)
  const edges = useRowEdges(chips, live)
  const turn = (dir: 1 | -1) => {
    const el = chips.current
    touch()
    el?.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: calm() ? 'instant' : 'smooth' })
  }
  const line = (
    <nav ref={nav} className="wd-line" aria-label={t('Магазин')}>
      <div className="wd-bar">
        <span className="mk-px-ring" aria-hidden="true" />
        <div ref={chips} className="wd-chips">
          {list.map(({ id, icon, label, track }) => (
            <Chip key={id} name={t(label)} icon={icon} active={at === id} track={track} pick={() => { release(); jumpTo(id) }} />
          ))}
        </div>
        {edges.left && <button type="button" className="wd-edge is-left" aria-label={t('Назад')} data-track="wardrobe_bar_left" onClick={() => turn(-1)}><span><WardrobeIcon name="left" /></span></button>}
        {edges.right && <button type="button" className="wd-edge is-right" aria-label={t('Далее')} data-track="wardrobe_bar_right" onClick={() => turn(1)}><span><WardrobeIcon name="right" /></span></button>}
      </div>
    </nav>
  )
  return (
    <>
      <div ref={slot} className="wd-slot" aria-hidden="true" />
      {home && createPortal(line, home)}
    </>
  )
}
