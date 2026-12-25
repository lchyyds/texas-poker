export function Brand({ admin = false }: { admin?: boolean }) {
  return (
    <span className="brand">
      <svg className="brand-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2.2c-1.3 2.9-7.4 7.2-7.4 11.4 0 2.5 1.8 4.2 4.1 4.2 1.3 0 2.3-.6 2.9-1.5-.1 1.7-.5 3.1-1.5 4.2-.2.2 0 .5.3.5h3.2c.3 0 .5-.3.3-.5-1-1.1-1.4-2.5-1.5-4.2.6.9 1.6 1.5 2.9 1.5 2.3 0 4.1-1.7 4.1-4.2 0-4.2-6.1-8.5-7.4-11.4Z" />
      </svg>
      <span className="brand-name">{admin ? '管理间' : '黑桃练习室'}</span>
    </span>
  )
}
