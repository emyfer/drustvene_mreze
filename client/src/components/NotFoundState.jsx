// Prikaz kad traženi resurs (druženje, grupa…) ne postoji, obrisan je ili ga korisnik ne smije vidjeti.
export default function NotFoundState({
  title = "Sadržaj nije dostupan",
  message = "Možda je obrisan ili nemaš pristup.",
  actionLabel = "Natrag",
  onAction,
}) {
  return (
    <div className="text-center py-10 px-4">
      <p className="text-4xl mb-3" aria-hidden="true">
        🔍
      </p>
      <h3 className="font-semibold text-gray-900 mb-1">{title}</h3>
      <p className="text-sm text-gray-500 mb-5">{message}</p>
      {onAction && (
        <button
          onClick={onAction}
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
