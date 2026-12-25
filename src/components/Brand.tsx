export function Brand({ admin = false }: { admin?: boolean }) {
  return (
    <span className="brand">
      <svg className="brand-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2.4C10.9 5.3 4 9.7 4 14.3c0 2.6 2 4.5 4.4 4.5 1.4 0 2.5-.6 3.1-1.5-.1 1.6-.6 3-1.8 4.1-.2.2-.1.6.2.6h4.2c.3 0 .4-.4.2-.6-1.2-1.1-1.7-2.5-1.8-4.1.6.9 1.7 1.5 3.1 1.5 2.4 0 4.4-1.9 4.4-4.5 0-4.6-6.9-9-8-11.9Z" />
      </svg>
      <span className="brand-name">{admin ? '管理间' : '黑桃练习室'}</span>
    </span>
  )
}
