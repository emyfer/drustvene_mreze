const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function Welcome({ user, setUser }) {
    const handleLogout = async () => {
        await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        });
        setUser?.(null);
    };
    return (
        <main className="welcome">
            <h1>Welcome to our application!</h1>
            <p>
                Your starting point for everything
                our application has to offer.
            </p>
            {user ? (
                <button type="button" onClick={handleLogout}>
                Log out
                </button>
            ) : (
                <a href={`${baseUrl}/auth/google`}>Sign in with Google</a>
            )}
        </main>
    );
}

export default Welcome;