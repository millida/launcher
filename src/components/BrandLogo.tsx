export function BrandLogo({ size = 76 }: { size?: number }) {
  return (
    <div className="brand-lockup">
      <img src="/millida-logo.svg" alt="" width={size} height={size} draggable={false} />
    </div>
  )
}
