export function Brand({ admin = false }: { admin?: boolean }) {
  return (
    <span className="brand">
      <img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" width="38" height="42" />
      <span>
        <span className="brand-name">{admin ? '管理间' : '黑桃练习室'}</span>
        <span aria-hidden="true" className="brand-sub">Spade Poker</span>
      </span>
    </span>
  )
}
