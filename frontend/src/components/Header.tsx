import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import Badge from 'react-bootstrap/Badge';
import Container from 'react-bootstrap/Container';
import Dropdown from 'react-bootstrap/Dropdown';
import Nav from 'react-bootstrap/Nav';
import Navbar from 'react-bootstrap/Navbar';
import NavDropdown from 'react-bootstrap/NavDropdown';
import Spinner from 'react-bootstrap/Spinner';
import { APP_NAME } from '../config';
import { useAuth } from '../auth/useAuth';
import { useChatRealtime } from '../chats/ChatRealtimeContext';
import type { UserRole } from '../api/auth';
import logo from '../assets/logo.svg';
import NotificationBell from './NotificationBell';

interface NavLinkItem {
    kind: 'link';
    to: string;
    label: string;
    icon: string;
    end?: boolean;
    roles?: UserRole[];
}

interface NavGroupChild {
    to: string;
    label: string;
    icon: string;
}

interface NavGroupItem {
    kind: 'group';
    id: string;
    label: string;
    icon: string;
    roles?: UserRole[];
    items: NavGroupChild[];
}

type NavEntry = NavLinkItem | NavGroupItem;

// Декларативна структура навігації: прямі посилання та тематичні випадаючі блоки
const NAV_ITEMS: NavEntry[] = [
    {
        kind: 'link',
        to: '/campaigns',
        label: 'Кампанії',
        icon: 'bi-mortarboard',
        roles: ['admin', 'supervisor', 'student'],
    },
    {
        kind: 'link',
        to: '/calendar',
        label: 'Календар',
        icon: 'bi-calendar3',
        roles: ['admin', 'supervisor', 'student'],
    },
    {
        kind: 'link',
        to: '/chats',
        label: 'Чати',
        icon: 'bi-chat-dots',
        roles: ['admin', 'supervisor', 'student'],
    },
    {
        kind: 'group',
        id: 'nav-participants',
        label: 'Учасники',
        icon: 'bi-people',
        roles: ['admin'],
        items: [
            { to: '/admin/users', label: 'Користувачі', icon: 'bi-person-lines-fill' },
            { to: '/admin/invitations', label: 'Запрошення', icon: 'bi-envelope-plus' },
            { to: '/admin/groups', label: 'Академічні групи', icon: 'bi-collection' },
        ],
    },
    {
        kind: 'group',
        id: 'nav-directories',
        label: 'Довідники',
        icon: 'bi-journal-bookmark',
        roles: ['admin'],
        items: [
            { to: '/admin/org-structure', label: 'Оргструктура', icon: 'bi-diagram-3' },
            { to: '/admin/specialties', label: 'Спеціальності', icon: 'bi-award' },
            { to: '/admin/educational-programs', label: 'Освітні програми', icon: 'bi-book' },
            { to: '/admin/review-criteria', label: 'Критерії оцінювання', icon: 'bi-sliders' },
        ],
    },
];

function isPathActive(pathname: string, target: string): boolean {
    return pathname === target || pathname.startsWith(`${target}/`);
}

export default function Header() {
    const { user, loading, logout } = useAuth();
    const { totalUnread } = useChatRealtime();
    const { pathname } = useLocation();

    const [expanded, setExpanded] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);

    const closeMenu = () => setExpanded(false);

    const handleLogout = async () => {
        closeMenu();
        setLoggingOut(true);
        try {
            await logout();
        } finally {
            setLoggingOut(false);
        }
    };

    const visibleItems = NAV_ITEMS.filter(
        (entry) => !entry.roles || (user && entry.roles.includes(user.role)),
    );

    return (
        <Navbar
            expand="lg"
            bg="white"
            expanded={expanded}
            onToggle={setExpanded}
            className="border-bottom shadow-sm sticky-top"
        >
            <Container>
                <Navbar.Brand
                    as={Link}
                    to="/"
                    onClick={closeMenu}
                    className="d-flex align-items-center me-2 me-lg-4 header-brand"
                    aria-label={`${APP_NAME} — на головну`}
                    title="На головну"
                >
                    <img
                        src={logo}
                        alt={APP_NAME}
                        height="35"
                        className="d-inline-block align-top header-brand-logo"
                    />
                </Navbar.Brand>

                <div className="d-flex align-items-center gap-1 gap-sm-2 order-lg-2 ms-auto header-actions">
                    {loading ? null : user ? (
                        <>
                            <NotificationBell onNavigate={closeMenu} />
                            <Dropdown align="end">
                                <Dropdown.Toggle
                                    variant="outline-secondary"
                                    className="d-flex align-items-center"
                                    aria-label="Меню користувача"
                                    disabled={loggingOut}
                                >
                                    {loggingOut ? (
                                        <Spinner size="sm" className="me-lg-2" aria-hidden="true" />
                                    ) : (
                                        <i className="bi bi-person-circle me-lg-2 fs-5" />
                                    )}
                                    <span className="d-none d-lg-inline">
                                        {loggingOut ? 'Вихід…' : user.email}
                                    </span>
                                </Dropdown.Toggle>
                                <Dropdown.Menu>
                                    <Dropdown.Item as={Link} to="/profile" onClick={closeMenu}>
                                        Профіль
                                    </Dropdown.Item>
                                    <Dropdown.Divider />
                                    <Dropdown.Item as="button" onClick={handleLogout}>
                                        Вийти
                                    </Dropdown.Item>
                                </Dropdown.Menu>
                            </Dropdown>
                        </>
                    ) : (
                        <Link
                            className="btn btn-outline-primary"
                            to="/login"
                            onClick={closeMenu}
                        >
                            Увійти
                        </Link>
                    )}

                    {visibleItems.length > 0 && (
                        <Navbar.Toggle aria-controls="main-nav" className="ms-sm-1" />
                    )}
                </div>

                <Navbar.Collapse id="main-nav" className="order-lg-1">
                    <Nav className="me-auto my-2 my-lg-0 gap-lg-1">
                        {visibleItems.map((entry) => {
                            if (entry.kind === 'link') {
                                const showChatUnread =
                                    entry.to === '/chats' && user && totalUnread > 0;
                                return (
                                    <Nav.Link
                                        key={entry.to}
                                        as={NavLink}
                                        to={entry.to}
                                        end={entry.end}
                                        onClick={closeMenu}
                                        className="header-nav-link text-nowrap d-inline-flex align-items-center gap-2 px-lg-3"
                                    >
                                        <i className={`bi ${entry.icon}`} aria-hidden="true" />
                                        <span>{entry.label}</span>
                                        {showChatUnread && (
                                            <Badge
                                                pill
                                                bg="danger"
                                                className="ms-1"
                                                aria-label={`Непрочитаних повідомлень: ${totalUnread}`}
                                            >
                                                {totalUnread > 99 ? '99+' : totalUnread}
                                            </Badge>
                                        )}
                                    </Nav.Link>
                                );
                            }

                            const activeChild = entry.items.find((child) =>
                                isPathActive(pathname, child.to),
                            );

                            return (
                                <NavDropdown
                                    key={entry.id}
                                    id={entry.id}
                                    active={Boolean(activeChild)}
                                    className="header-nav-dropdown text-nowrap"
                                    title={
                                        <span className="d-inline-flex align-items-center gap-2">
                                            <i className={`bi ${entry.icon}`} aria-hidden="true" />
                                            <span>{entry.label}</span>
                                            {activeChild && (
                                                <span className="header-active-sublabel d-inline-flex align-items-center gap-1">
                                                    <span aria-hidden="true">/</span>
                                                    <span>{activeChild.label}</span>
                                                </span>
                                            )}
                                        </span>
                                    }
                                >
                                    {entry.items.map((child) => {
                                        const isActive = isPathActive(pathname, child.to);
                                        return (
                                            <NavDropdown.Item
                                                key={child.to}
                                                as={NavLink}
                                                to={child.to}
                                                onClick={closeMenu}
                                                className="d-flex align-items-center gap-2"
                                            >
                                                <i
                                                    className={`bi ${child.icon} text-muted header-dropdown-icon`}
                                                    aria-hidden="true"
                                                />
                                                <span className="flex-grow-1">{child.label}</span>
                                                {isActive && (
                                                    <i
                                                        className="bi bi-check2 text-body ms-2"
                                                        aria-hidden="true"
                                                    />
                                                )}
                                            </NavDropdown.Item>
                                        );
                                    })}
                                </NavDropdown>
                            );
                        })}
                    </Nav>
                </Navbar.Collapse>
            </Container>
        </Navbar>
    );
}
