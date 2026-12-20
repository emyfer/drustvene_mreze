import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Welcome from '../pages/Welcome';

function AppRouter({ user, setUser }) {
    return (
        <BrowserRouter>
            <Routes>
                <Route
                    path="/"
                    element={<Welcome user={user} setUser={setUser} />}
                />
            </Routes>
        </BrowserRouter>
    );
}

export default AppRouter;


