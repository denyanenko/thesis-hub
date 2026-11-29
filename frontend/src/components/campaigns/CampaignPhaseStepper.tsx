import Badge from 'react-bootstrap/Badge';
import type { CampaignListItem } from '../../api/campaigns';
import {
    CAMPAIGN_STATUS_META,
    CAMPAIGN_STATUS_STEPS,
    formatDateTimeShort,
} from './campaignLabels';

interface CampaignPhaseStepperProps {
    campaign: CampaignListItem;
}

export default function CampaignPhaseStepper({ campaign }: CampaignPhaseStepperProps) {
    const currentIndex = CAMPAIGN_STATUS_STEPS.indexOf(campaign.status);

    const getStepDates = (step: (typeof CAMPAIGN_STATUS_STEPS)[number]): string | null => {
        if (step === 'supervisor_selection') {
            if (campaign.selectionStartsAt || campaign.selectionEndsAt) {
                return `${formatDateTimeShort(campaign.selectionStartsAt)} — ${formatDateTimeShort(campaign.selectionEndsAt)}`;
            }
        }
        if (step === 'defense') {
            if (campaign.defenseStartsAt || campaign.defenseEndsAt) {
                return `${formatDateTimeShort(campaign.defenseStartsAt)} — ${formatDateTimeShort(campaign.defenseEndsAt)}`;
            }
        }
        if (step === 'completed' && campaign.completedAt) {
            return formatDateTimeShort(campaign.completedAt);
        }
        return null;
    };

    return (
        <div className="bg-white border rounded-3 p-3 shadow-sm mb-4">
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                <div className="small text-muted fw-semibold text-uppercase">
                    Життєвий цикл кампанії
                </div>
                <div className="small text-muted">
                    {CAMPAIGN_STATUS_META[campaign.status].description}
                </div>
            </div>

            <div className="row g-2">
                {CAMPAIGN_STATUS_STEPS.map((step, idx) => {
                    const meta = CAMPAIGN_STATUS_META[step];
                    const isCompleted = idx < currentIndex || campaign.status === 'completed';
                    const isCurrent = idx === currentIndex;
                    const dates = getStepDates(step);

                    return (
                        <div key={step} className="col-12 col-sm-6 col-lg">
                            <div
                                className={`h-100 rounded-2 border p-2 px-3 d-flex flex-column justify-content-between ${
                                    isCurrent
                                        ? 'border-primary bg-primary-subtle'
                                        : isCompleted
                                          ? 'border-success-subtle bg-light'
                                          : 'border-light-subtle bg-white text-muted'
                                }`}
                            >
                                <div className="d-flex align-items-center justify-content-between gap-2">
                                    <span className="fw-semibold small d-flex align-items-center gap-1">
                                        <i
                                            className={`bi ${
                                                isCompleted && !isCurrent
                                                    ? 'bi-check-circle-fill text-success'
                                                    : meta.icon
                                            } ${isCurrent ? 'text-primary' : ''}`}
                                        />
                                        <span>{meta.shortLabel}</span>
                                    </span>
                                    {isCurrent && (
                                        <Badge bg="primary" className="fw-normal">
                                            Зараз
                                        </Badge>
                                    )}
                                </div>
                                {dates && (
                                    <div className="small text-muted mt-1" style={{ fontSize: '0.75rem' }}>
                                        <i className="bi bi-calendar3 me-1" />
                                        {dates}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
