
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Welcome from '../pages/Welcome';

function AppRouter() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<Welcome />} />
            </Routes>
        </BrowserRouter>
    );
}

export default AppRouter;
