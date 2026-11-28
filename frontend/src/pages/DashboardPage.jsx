import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, CheckCircle2, Play, RefreshCw, Sparkles } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import InventoryPipelineViewer from '../components/InventoryPipelineViewer';
import { formatINR } from '../utils/currency';

export default function DashboardPage() {
  const { isManagerOrAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [nearExpiryDays, setNearExpiryDays] = useState(7);
  const [category, setCategory] = useState('');
  const [seasonalTag, setSeasonalTag] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [expiryStatus, setExpiryStatus] = useState('');
  const [actionTab, setActionTab] = useState('reorders');
  const [selectedPipeline, setSelectedPipeline] = useState(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoMessage, setDemoMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ nearExpiryDays: String(nearExpiryDays) });
      if (category) qs.set('category', category);
      if (seasonalTag) qs.set('seasonalTag', seasonalTag);
      if (stockStatus) qs.set('stockStatus', stockStatus);
      if (expiryStatus) qs.set('expiryStatus', expiryStatus);

      const res = await apiRequest(`/dashboard/summary?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearExpiryDays, category, seasonalTag, stockStatus, expiryStatus]);

  const handleLoadDemo = async () => {
    setDemoLoading(true);
    setDemoMessage('');
    setError('');
    try {
      const res = await apiRequest('/demo/load-scenarios', { method: 'POST' });
      setDemoMessage(res.message);
      if (res.pipelineRun) setSelectedPipeline(res.pipelineRun);
      await loadDashboard();
    } catch (err) {
      setError(err.message);
    } finally {
      setDemoLoading(false);
    }
  };

  if (loading && !data) return <div className="card">Loading store operations dashboard...</div>;
  if (error && !data) return <div className="alert alert-error">{error}</div>;
  if (!data) return null;

  const {
    kpis,
    filters = { categories: [], seasonalTags: [] },
    charts,
    reorderRecommendations,
    wasteRecommendations,
    recentPipelines = [],
    modelSummary,
  } = data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Store Overview</h1>
          <p className="page-subtitle">
            Active stock, expiry alerts, automated ML pipeline, and waste trends
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {isManagerOrAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={demoLoading}
              onClick={handleLoadDemo}
            >
              <Sparkles size={15} />
              {demoLoading ? 'Loading Demo...' : 'Demo Mode: Sweet Shop Scenarios'}
            </button>
          )}
          <Link to="/inventory" className="btn">
            <Play size={14} /> Add Product & Run Pipeline
          </Link>
          <button type="button" className="btn" onClick={loadDashboard}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {demoMessage && <div className="alert alert-success">{demoMessage}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {selectedPipeline && (
        <InventoryPipelineViewer
          pipelineRun={selectedPipeline}
          onClose={() => setSelectedPipeline(null)}
        />
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div
          className="filters-bar"
          style={{ marginBottom: 0, gridTemplateColumns: 'repeat(5, 1fr)' }}
        >
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All Categories</option>
            {(filters.categories || []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={seasonalTag}
            onChange={(e) => setSeasonalTag(e.target.value)}
          >
            <option value="">All Festivals / Seasons</option>
            {['None', 'Diwali', 'Holi', 'Festive', 'Summer', 'Winter', 'Monsoon'].map((tag) => (
              <option key={tag} value={tag}>
                {tag === 'None' ? 'Regular Items' : tag}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={stockStatus}
            onChange={(e) => setStockStatus(e.target.value)}
          >
            <option value="">All Stock Statuses</option>
            <option value="in_stock">In Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="out_of_stock">Out of Stock</option>
          </select>

          <select
            className="select"
            value={expiryStatus}
            onChange={(e) => setExpiryStatus(e.target.value)}
          >
            <option value="">All Expiry States</option>
            <option value="fresh">Valid / Active</option>
            <option value="near_expiry">Near Expiry</option>
            <option value="expired">Expired</option>
          </select>

          <select
            className="select"
            value={nearExpiryDays}
            onChange={(e) => setNearExpiryDays(Number(e.target.value))}
          >
            <option value={3}>Expiry Window: 3 days</option>
            <option value={7}>Expiry Window: 7 days</option>
            <option value={14}>Expiry Window: 14 days</option>
            <option value={30}>Expiry Window: 30 days</option>
          </select>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">Total Products</div>
          <div className="kpi-value">{kpis.totalProducts}</div>
          <div className="kpi-meta">{kpis.totalPhysicalStock} physical units</div>
        </div>

        <div className="card">
          <div className="kpi-label">Available Active Stock</div>
          <div className="kpi-value" style={{ color: '#0f766e' }}>
            {kpis.totalActiveStock}
          </div>
          <div className="kpi-meta">Excludes expired stock</div>
        </div>

        <div className="card">
          <div className="kpi-label">Expired Products</div>
          <div className="kpi-value" style={{ color: '#dc2626' }}>
            {kpis.expiredItemCount ?? 0} SKUs
          </div>
          <div className="kpi-meta">{kpis.totalExpiredStock} expired units</div>
        </div>

        <div className="card">
          <div className="kpi-label">Near-Expiry Products</div>
          <div className="kpi-value" style={{ color: '#d97706' }}>
            {kpis.nearExpiryItemCount} SKUs
          </div>
          <div className="kpi-meta">
            {kpis.totalNearExpiryStock} units within {nearExpiryDays}d
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Restocking Needed</div>
          <div className="kpi-value" style={{ color: '#b45309' }}>
            {reorderRecommendations.length}
          </div>
          <div className="kpi-meta">
            {kpis.lowStockCount} low · {kpis.outOfStockCount} out
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">High-Demand / Stockout</div>
          <div className="kpi-value" style={{ color: '#1d4ed8' }}>
            {kpis.predictedHighDemandCount ?? kpis.predictedStockoutCount} SKUs
          </div>
          <div className="kpi-meta">
            {kpis.predictedStockoutCount} stockout risk ·{' '}
            {modelSummary ? modelSummary.selectedDemandAlgorithm : 'ML Active'}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">30-Day Food Waste</div>
          <div className="kpi-value" style={{ color: '#dc2626' }}>
            {formatINR(kpis.estimatedWasteLoss30d)}
          </div>
          <div className="kpi-meta">{kpis.estimatedWasteUnits30d} units discarded</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="section-title">Stock Levels by Category</h3>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={charts.stockByCategory}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="healthyActive" name="Active" stackId="a" fill="#0f766e" />
                <Bar dataKey="nearExpiry" name="Near Expiry" stackId="a" fill="#f59e0b" />
                <Bar dataKey="expired" name="Expired" stackId="a" fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="section-title">Daily Demand: Actual vs ML Forecast</h3>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <LineChart data={charts.demandTrend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="actualUnits"
                  name="Actual Sold"
                  stroke="#0f766e"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedUnits"
                  name="Forecast"
                  stroke="#1d4ed8"
                  strokeDasharray="5 5"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="section-title">
          <span>Waste Trends (Last 30 Days)</span>
          <Link to="/waste" className="btn btn-sm">
            Full Waste Report <ArrowRight size={13} />
          </Link>
        </h3>
        <div style={{ width: '100%', height: 210 }}>
          <ResponsiveContainer>
            <BarChart data={charts.wasteTrends}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="expired" name="Expired" stackId="w" fill="#dc2626" />
              <Bar dataKey="spoiled" name="Spoiled" stackId="w" fill="#ea580c" />
              <Bar dataKey="damaged" name="Damaged" stackId="w" fill="#ca8a04" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="section-title" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${actionTab === 'reorders' ? 'btn-primary' : ''}`}
                onClick={() => setActionTab('reorders')}
              >
                Reorder Alerts ({reorderRecommendations.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${actionTab === 'waste' ? 'btn-primary' : ''}`}
                onClick={() => setActionTab('waste')}
              >
                <AlertTriangle size={13} /> Recommendations ({wasteRecommendations.length})
              </button>
            </div>
            <Link
              to={actionTab === 'reorders' ? '/forecasts' : '/waste'}
              style={{ fontSize: '0.8rem', color: '#0f766e', textDecoration: 'none' }}
            >
              Open Planner →
            </Link>
          </div>

          {actionTab === 'reorders' ? (
            reorderRecommendations.length === 0 ? (
              <div className="alert alert-success">
                <CheckCircle2 size={15} /> All active stock levels are healthy.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Active / Min</th>
                      <th>Order Qty</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reorderRecommendations.slice(0, 6).map((rec) => (
                      <tr key={rec.productId}>
                        <td>
                          <strong>{rec.name}</strong>
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {rec.predictedStockoutDays
                              ? `Runs out in ~${rec.predictedStockoutDays}d`
                              : `Est. ${rec.predictedDailyDemand}/day`}
                          </div>
                        </td>
                        <td>
                          {rec.activeUsableQuantity} / {rec.minStockThreshold}
                        </td>
                        <td>
                          <strong style={{ color: '#0f766e' }}>
                            +{rec.recommendedQuantity} {rec.unit}
                          </strong>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              rec.predictionSource === 'ml_model' ? 'badge-blue' : 'badge-slate'
                            }`}
                          >
                            {rec.predictionSource === 'ml_model' ? 'ML' : 'Rule'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : wasteRecommendations.length === 0 ? (
            <div className="alert alert-success">No urgent waste risks detected.</div>
          ) : (
            wasteRecommendations.slice(0, 5).map((adv, idx) => (
              <div
                key={`${adv.productId}-${idx}`}
                style={{
                  padding: '9px 0',
                  borderBottom: '1px solid #e2e8f0',
                  fontSize: '0.84rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                  <strong>{adv.productName}</strong>
                  <span
                    className={`badge ${
                      adv.priority === 'critical'
                        ? 'badge-red'
                        : adv.priority === 'high'
                        ? 'badge-amber'
                        : 'badge-blue'
                    }`}
                  >
                    {adv.title}
                  </span>
                </div>
                <div style={{ color: '#475569' }}>{adv.action}</div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          <h3 className="section-title">
            <span>Recent Automated Pipeline Activity</span>
            <Link
              to="/inventory"
              style={{ fontSize: '0.8rem', color: '#0f766e', textDecoration: 'none' }}
            >
              View Inventory →
            </Link>
          </h3>
          {recentPipelines.length === 0 ? (
            <div style={{ color: '#64748b', fontSize: '0.85rem' }}>
              Add a product, checkout a cart, or click Demo Mode above to see live pipeline runs.
            </div>
          ) : (
            <div>
              {recentPipelines.slice(0, 6).map((run) => (
                <div
                  key={run._id}
                  style={{
                    padding: '9px 0',
                    borderBottom: '1px solid #e2e8f0',
                    fontSize: '0.84rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div>
                    <div>
                      <strong>{run.productName}</strong>{' '}
                      <span
                        className={`badge ${
                          run.overallStatus === 'completed'
                            ? 'badge-green'
                            : run.overallStatus === 'warning'
                            ? 'badge-amber'
                            : 'badge-red'
                        }`}
                      >
                        {run.overallStatus}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      {run.triggerType.replaceAll('_', ' ')} ·{' '}
                      {new Date(run.createdAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelectedPipeline(run)}
                  >
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
