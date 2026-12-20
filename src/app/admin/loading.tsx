export default function AdminLoading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="sk" style={{ height: 34, width: 260, marginBottom: 20 }} />
      <div className="tiles">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="sk" style={{ height: 120 }} />
        ))}
      </div>
      <div className="g" style={{ marginTop: 16 }}>
        <div className="sk c8" style={{ height: 300 }} />
        <div className="sk c4" style={{ height: 300 }} />
      </div>
    </div>
  );
}
