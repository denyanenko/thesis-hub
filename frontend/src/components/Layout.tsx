import { Outlet } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';

interface LayoutProps {
    /** Показувати футер? За замовчуванням так. */
    showFooter?: boolean;
    /** Зафіксувати висоту робочої області на весь екран (100dvh, без загального скролу). */
    fullHeight?: boolean;
}

export default function Layout({ showFooter = true, fullHeight = false }: LayoutProps) {
    return (
        <div
            className={
                fullHeight ? 'd-flex flex-column chat-viewport' : 'd-flex flex-column min-vh-100'
            }
        >
            <Header />
            <main
                className={
                    fullHeight
                        ? 'flex-grow-1 bg-body-tertiary d-flex flex-column overflow-hidden'
                        : 'flex-grow-1 bg-body-tertiary'
                }
                style={fullHeight ? { minHeight: 0 } : undefined}
            >
                <Outlet />
            </main>
            {showFooter && <Footer />}
        </div>
    );
}
