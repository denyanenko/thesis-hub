import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Breadcrumb from 'react-bootstrap/Breadcrumb';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import Spinner from 'react-bootstrap/Spinner';
import {
    CAMPAIGNS_KEY,
    campaignWorkspaceKey,
    fetchCampaignWorkspace,
    type CampaignWorkspaceResponse,
} from '../api/campaigns';
import { ApiError } from '../api/client';
import { CALENDAR_KEY, campaignDeadlinesKey } from '../api/deadlines';
import AdminCampaignRequestsSection from '../components/campaigns/AdminCampaignRequestsSection';
import AdminCampaignWorkspace from '../components/campaigns/AdminCampaignWorkspace';
import CampaignDeadlinesSection from '../components/campaigns/CampaignDeadlinesSection';
import CampaignPhaseStepper from '../components/campaigns/CampaignPhaseStepper';
import StudentCampaignViews from '../components/campaigns/StudentCampaignViews';
import SupervisorCampaignView from '../components/campaigns/SupervisorCampaignView';
import {
    CAMPAIGN_STATUS_META,
    DEGREE_LEVEL_LABELS,
} from '../components/campaigns/campaignLabels';

export default function CampaignWorkspacePage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const campaignId = Number(id);
    const validId = Number.isInteger(campaignId) && campaignId > 0;

    const {
        data: workspace,
        isLoading,
        error,
    } = useQuery({
        queryKey: validId ? campaignWorkspaceKey(campaignId) : ['campaigns', 'invalid'],
        queryFn: () => fetchCampaignWorkspace(campaignId),
        enabled: validId,
    });

    const handleWorkspaceUpdated = (next: CampaignWorkspaceResponse) => {
        queryClient.setQueryData(campaignWorkspaceKey(campaignId), next);
        void queryClient.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
        void queryClient.invalidateQueries({
            queryKey: campaignDeadlinesKey(campaignId),
        });
        void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
    };

    const handleDeadlinesMutated = () => {
        void queryClient.invalidateQueries({
            queryKey: campaignWorkspaceKey(campaignId),
        });
    };

    const handleDeleted = () => {
        void queryClient.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
        void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
        navigate('/campaigns', { replace: true });
    };

    if (!validId) {
        return (
            <Container className="py-4">
                <Alert variant="danger">Некоректний ідентифікатор кампанії.</Alert>
                <Link to="/campaigns" className="btn btn-outline-secondary">
                    Повернутися до списку кампаній
                </Link>
            </Container>
        );
    }

    if (isLoading) {
        return (
            <Container className="py-5 text-center">
                <Spinner animation="border" variant="primary" />
                <div className="text-muted mt-2">
                    Завантаження робочого простору кампанії…
                </div>
            </Container>
        );
    }

    if (error || !workspace) {
        return (
            <Container className="py-4">
                <Alert variant="danger" className="mb-3">
                    {error instanceof ApiError
                        ? error.message
                        : 'Не вдалося відкрити кампанію або у вас немає доступу.'}
                </Alert>
                <Button
                    variant="outline-secondary"
                    onClick={() => navigate('/campaigns')}
                >
                    <i className="bi bi-arrow-left me-2" />
                    До списку кампаній
                </Button>
            </Container>
        );
    }

    const { campaign, viewerRole } = workspace;
    const statusMeta = CAMPAIGN_STATUS_META[campaign.status];

    return (
        <Container className="py-4">
            {/* Навігаційний ланцюжок */}
            <Breadcrumb className="mb-3 small">
                <Breadcrumb.Item linkAs={Link} linkProps={{ to: '/campaigns' }}>
                    Кампанії
                </Breadcrumb.Item>
                <Breadcrumb.Item active>{campaign.name}</Breadcrumb.Item>
            </Breadcrumb>

            {/* Заголовок кампанії */}
            <div className="d-flex flex-column flex-md-row align-items-md-start justify-content-between gap-3 mb-4">
                <div>
                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                        <h1 className="h3 fw-bold mb-0">{campaign.name}</h1>
                        <Badge bg={statusMeta.badgeBg} className="fs-6 fw-normal">
                            <i className={`bi ${statusMeta.icon} me-1`} />
                            {statusMeta.label}
                        </Badge>
                    </div>
                    <div className="text-muted small d-flex flex-wrap gap-2 align-items-center">
                        <span>
                            <i className="bi bi-building me-1" />
                            {campaign.orgUnit.name}
                            {campaign.orgUnit.parentShortName
                                ? ` (${campaign.orgUnit.parentShortName})`
                                : ''}
                        </span>
                        <span>·</span>
                        <span>
                            <i className="bi bi-mortarboard me-1" />
                            {DEGREE_LEVEL_LABELS[campaign.degreeLevel]}
                        </span>
                        <span>·</span>
                        <span>
                            <i className="bi bi-calendar3 me-1" />
                            {campaign.academicYear} н.р.
                        </span>
                    </div>
                    {campaign.description && (
                        <p className="text-muted mt-2 mb-0" style={{ maxWidth: '820px' }}>
                            {campaign.description}
                        </p>
                    )}
                </div>

                <Link
                    to="/campaigns"
                    className="btn btn-outline-secondary btn-sm align-self-start"
                >
                    <i className="bi bi-arrow-left me-1" />
                    Усі кампанії
                </Link>
            </div>

            {/* Візуальний таймлайн етапів */}
            <CampaignPhaseStepper campaign={campaign} />

            {/* Динамічний робочий простір залежно від ролі та стану */}
            {viewerRole === 'admin' && (
                <>
                    <AdminCampaignWorkspace
                        workspace={workspace}
                        onWorkspaceUpdated={handleWorkspaceUpdated}
                        onDeleted={handleDeleted}
                    />
                    <AdminCampaignRequestsSection workspace={workspace} />
                </>
            )}
            {viewerRole === 'supervisor' && (
                <SupervisorCampaignView
                    workspace={workspace}
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                />
            )}
            {viewerRole === 'student' && (
                <StudentCampaignViews
                    workspace={workspace}
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                />
            )}

            {/* Графік та дедлайни кампанії */}
            <CampaignDeadlinesSection
                campaignId={campaignId}
                onWorkspaceMutated={handleDeadlinesMutated}
            />
        </Container>
    );
}
