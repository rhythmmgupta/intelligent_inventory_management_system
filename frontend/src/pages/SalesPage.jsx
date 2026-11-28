import React, { useEffect, useState } from 'react';
import { Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import InventoryPipelineViewer from '../components/InventoryPipelineViewer';
import { formatINR } from '../utils/currency';

export default function SalesPage() {
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [productId, setProductId] = useState('');
  const [quantitySold, setQuantitySold] = useState(3);
  const [wasDiscounted, setWasDiscounted] = useState(false);
  const [cart, setCart] = useState([]);
  const [lastSales, setLastSales] = useState([]);
  const [pipelineRuns, setPipelineRuns] = useState([]);
  const [selectedRunIdx, setSelectedRunIdx] = useState(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    const [invRes, salesRes] = await Promise.all([
      apiRequest('/inventory'),
      apiRequest('/sales?limit=25'),
    ]);
    const list = invRes.items || [];
    setProducts(list);
    if (!productId && list.length > 0) setProductId(list[0].id);
    setSales(salesRes.sales || []);
  };

  useEffect(() => {
    loadData().catch((err) => setError(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedProduct = products.find((p) => p.id === productId);

  const handleAddToCart = (e) => {
    e.preventDefault();
    setError('');
    if (!selectedProduct) return;
    const qty = Number(quantitySold);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('Quantity must be greater than 0.');
      return;
    }
    const unitPrice = wasDiscounted
      ? Number((selectedProduct.sellingPrice * 0.75).toFixed(2))
      : selectedProduct.sellingPrice;

    setCart((prev) => {
      const existing = prev.find((c) => c.productId === selectedProduct.id);
      if (existing) {
        return prev.map((c) =>
          c.productId === selectedProduct.id
            ? { ...c, quantitySold: Number((c.quantitySold + qty).toFixed(2)) }
            : c
        );
      }
      return [
        ...prev,
        {
          productId: selectedProduct.id,
          name: selectedProduct.name,
          unit: selectedProduct.unit,
          quantitySold: qty,
          unitSellingPrice: unitPrice,
          wasDiscounted,
          activeAvailable: selectedProduct.activeUsableQuantity,
        },
      ];
    });
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setError('');
    setLastSales([]);
    setPipelineRuns([]);
    setSubmitting(true);
    try {
      const res = await apiRequest('/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map((c) => ({
            productId: c.productId,
            quantitySold: c.quantitySold,
            unitSellingPrice: c.unitSellingPrice,
            wasDiscounted: c.wasDiscounted,
          })),
        }),
      });
      setLastSales(res.sales || []);
      setPipelineRuns(res.pipelineRuns || []);
      setSelectedRunIdx(0);
      setCart([]);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const cartTotal = cart.reduce((sum, c) => sum + c.quantitySold * c.unitSellingPrice, 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Cart, Checkout & FEFO Deduction</h1>
          <p className="page-subtitle">
            Add items to cart, deduct earliest-expiring active batches via FEFO, and watch the ML pipeline run
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {lastSales.length > 0 && (
        <div className="alert alert-success">
          <strong>
            Checkout Completed (
            {formatINR(lastSales.reduce((s, x) => s + x.totalRevenue, 0))})
          </strong>{' '}
          — FEFO allocations:{' '}
          {lastSales
            .flatMap((s) =>
              s.batchAllocations.map(
                (a) => `${a.batchNumber} (-${a.quantityDeducted}, exp ${a.expiryDate.slice(0, 10)})`
              )
            )
            .join(', ')}
        </div>
      )}

      {pipelineRuns.length > 0 && (
        <div>
          {pipelineRuns.length > 1 && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
              {pipelineRuns.map((run, idx) => (
                <button
                  key={run._id || idx}
                  type="button"
                  className={`btn btn-sm ${idx === selectedRunIdx ? 'btn-primary' : ''}`}
                  onClick={() => setSelectedRunIdx(idx)}
                >
                  Pipeline: {run.productName}
                </button>
              ))}
            </div>
          )}
          <InventoryPipelineViewer
            pipelineRun={pipelineRuns[selectedRunIdx]}
            onClose={() => setPipelineRuns([])}
          />
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3 className="section-title">Add Item to Cart</h3>
          <form onSubmit={handleAddToCart}>
            <div className="form-field" style={{ marginBottom: 12 }}>
              <label>Product</label>
              <select
                className="select"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — Active: {p.activeUsableQuantity} {p.unit}
                    {p.expiredQuantity > 0 ? ` (${p.expiredQuantity} expired blocked)` : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedProduct && (
              <div className="alert alert-info" style={{ fontSize: '0.82rem' }}>
                Active Usable: <strong>{selectedProduct.activeUsableQuantity}</strong> · Expired
                (Blocked): <strong>{selectedProduct.expiredQuantity}</strong> · Price:{' '}
                <strong>{formatINR(selectedProduct.sellingPrice)}</strong>
              </div>
            )}

            <div className="form-field" style={{ marginBottom: 12 }}>
              <label>Quantity</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                className="input"
                value={quantitySold}
                onChange={(e) => setQuantitySold(e.target.value)}
                required
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 16,
                fontSize: '0.86rem',
              }}
            >
              <input
                type="checkbox"
                checked={wasDiscounted}
                onChange={(e) => setWasDiscounted(e.target.checked)}
              />
              Apply 25% Near-Expiry Markdown Discount
            </label>

            <button type="submit" className="btn btn-primary" disabled={!productId}>
              <Plus size={15} /> Add to Cart
            </button>
          </form>

          <hr style={{ margin: '18px 0', border: 0, borderTop: '1px solid #e2e8f0' }} />

          <h3 className="section-title">
            <span>Current Cart ({cart.length})</span>
            <span>{formatINR(cartTotal)}</span>
          </h3>
          {cart.length === 0 ? (
            <div style={{ color: '#64748b', fontSize: '0.84rem' }}>
              Cart is empty. Add products above and click Checkout to run FEFO + ML pipeline.
            </div>
          ) : (
            <>
              <div className="table-wrap" style={{ marginBottom: 12 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Subtotal</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cart.map((c) => (
                      <tr key={c.productId}>
                        <td>{c.name}</td>
                        <td>
                          {c.quantitySold} {c.unit}
                        </td>
                        <td>{formatINR(c.quantitySold * c.unitSellingPrice)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() =>
                              setCart((prev) => prev.filter((x) => x.productId !== c.productId))
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={handleCheckout}
              >
                <ShoppingCart size={15} />{' '}
                {submitting ? 'Running FEFO & ML Pipeline...' : 'Checkout Cart'}
              </button>
            </>
          )}
        </div>

        <div className="card">
          <h3 className="section-title">Recent Sales & Batch Allocations</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Revenue</th>
                  <th>FEFO Batches</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s._id}>
                    <td>{s.saleDate.slice(0, 10)}</td>
                    <td>{s.productId?.name || 'Item'}</td>
                    <td>{s.quantitySold}</td>
                    <td>{formatINR(s.totalRevenue)}</td>
                    <td style={{ fontSize: '0.78rem' }}>
                      {s.batchAllocations.length > 0
                        ? s.batchAllocations
                            .map((a) => `${a.batchNumber}(-${a.quantityDeducted})`)
                            .join(', ')
                        : 'Historical Seed'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
