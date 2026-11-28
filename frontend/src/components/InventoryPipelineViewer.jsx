import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { PredictionSourceBadge, StockStatusBadges } from './StatusBadges';

const STATUS_META = {
  pending: { label: 'Pending', cls: 'badge-slate', Icon: Clock },
  processing: { label: 'Processing', cls: 'badge-blue', Icon: Loader2 },
  completed: { label: 'Completed', cls: 'badge-green', Icon: CheckCircle2 },
  warning: { label: 'Warning', cls: 'badge-amber', Icon: AlertTriangle },
  failed: { label: 'Failed', cls: 'badge-red', Icon: XCircle },
};

export default function InventoryPipelineViewer({ pipelineRun, onClose = null, animate = true }) {
  const [revealedCount, setRevealedCount] = useState(animate ? 1 : 99);

  useEffect(() => {
    if (!pipelineRun?.steps?.length) return undefined;
    if (!animate) {
      setRevealedCount(pipelineRun.steps.length + 1);
      return undefined;
    }
    setRevealedCount(1);
    const timer = setInterval(() => {
      setRevealedCount((prev) => {
        if (prev >= pipelineRun.steps.length + 1) {
          clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, 140);
    return () => clearInterval(timer);
  }, [pipelineRun, animate]);

  if (!pipelineRun) return null;

  const steps = pipelineRun.steps || [];
  const snap = pipelineRun.snapshot || {};
  const pred = snap.prediction || null;
  const recs = snap.recommendations || [];

  return (
    <div className="card" style={{ marginBottom: 18, borderColor: '#0f766e', borderWidth: 1.5 }}>
      <div className="section-title" style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Sparkles size={17} color="#0f766e" />
          <span>Automated Inventory Pipeline — {pipelineRun.productName}</span>
          <span className="badge badge-slate">{pipelineRun.sku}</span>
          {pipelineRun.seasonalTag && pipelineRun.seasonalTag !== 'None' && (
            <span className="badge badge-blue">Festival/Season: {pipelineRun.seasonalTag}</span>
          )}
          <span
            className={`badge ${
              pipelineRun.overallStatus === 'completed'
                ? 'badge-green'
                : pipelineRun.overallStatus === 'warning'
                ? 'badge-amber'
                : 'badge-red'
            }`}
          >
            Pipeline: {pipelineRun.overallStatus.toUpperCase()}
          </span>
        </div>
        {onClose && (
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Hide Pipeline
          </button>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 8,
          marginBottom: 14,
        }}
      >
        {steps.map((step, idx) => {
          const stepNumber = idx + 1;
          let displayStatus = step.status;
          if (stepNumber > revealedCount) displayStatus = 'pending';
          else if (stepNumber === revealedCount && revealedCount <= steps.length)
            displayStatus = 'processing';

          const meta = STATUS_META[displayStatus] || STATUS_META.pending;
          const Icon = meta.Icon;

          return (
            <div
              key={step.key}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: '9px 10px',
                background: displayStatus === 'processing' ? '#eff6ff' : '#f8fafc',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  marginBottom: 4,
                }}
              >
                <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#334155' }}>
                  {stepNumber}. {step.label}
                </span>
                {idx < steps.length - 1 && <ArrowRight size={12} color="#94a3b8" />}
              </div>
              <div style={{ marginBottom: 4 }}>
                <span className={`badge ${meta.cls}`}>
                  <Icon size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                  {meta.label}
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: '#475569' }}>
                {displayStatus === 'pending' ? 'Waiting in queue...' : step.detail}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid-2" style={{ marginBottom: 0 }}>
        <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12, fontSize: '0.84rem' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            Stock & Expiry Validation Summary
          </div>
          <div style={{ marginBottom: 6 }}>
            <StockStatusBadges labels={snap.statusLabels || []} />
          </div>
          <div>
            Active Usable: <strong>{snap.activeUsableQuantity} {snap.unit}</strong> · Physical:{' '}
            <strong>{snap.totalPhysicalQuantity}</strong> · Expired Excluded:{' '}
            <strong style={{ color: '#dc2626' }}>{snap.expiredQuantity}</strong> · Min Threshold:{' '}
            <strong>{snap.minStockThreshold}</strong>
          </div>
          {snap.earliestDaysRemaining !== null && snap.earliestDaysRemaining !== undefined && (
            <div style={{ marginTop: 4, color: '#475569' }}>
              Days Remaining Before Earliest Expiry:{' '}
              <strong>{snap.earliestDaysRemaining} day(s)</strong>
            </div>
          )}

          {recs.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <strong>Recommendations:</strong>
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                {recs.map((r, i) => (
                  <li key={`${r.type}-${i}`} style={{ marginBottom: 3 }}>
                    {r.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12, fontSize: '0.84rem' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            ML Demand Prediction & Restocking Decision
          </div>
          {!pred ? (
            <div className="alert alert-error" style={{ marginBottom: 0 }}>
              ML model unavailable and fallback could not run.
            </div>
          ) : (
            <>
              <div style={{ marginBottom: 6 }}>
                <PredictionSourceBadge source={pred.predictionSource} modelUsed={pred.modelUsed} />
                <span className="badge badge-slate">
                  Confidence: {Math.round((pred.confidenceScore || 0.75) * 100)}%
                </span>
              </div>
              <div>
                Predicted Demand: <strong>{pred.predictedDailyDemand}/day</strong> (
                <strong>{pred.predicted7DayDemand} {snap.unit}</strong> over{' '}
                {pred.predictionPeriod || 'Next 7 Days'})
              </div>
              <div style={{ marginTop: 4 }}>
                Current Active Stock: <strong>{snap.activeUsableQuantity}</strong> · Recommended
                Reorder Point: <strong>{pred.recommendedReorderPoint}</strong> · Recommended Order:{' '}
                <strong>
                  {pred.recommendedReorderQuantity > 0
                    ? `+${pred.recommendedReorderQuantity} ${snap.unit} (Restock Required)`
                    : '0 (Sufficient)'}
                </strong>
              </div>
              <div style={{ marginTop: 6, color: '#334155' }}>
                <strong>Why:</strong> {pred.explanation}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
