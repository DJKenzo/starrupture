import { useEffect, useMemo, useState } from 'react';
import { purityLabel, type ItemId, type Purity } from '../data/gameData';
import { buildCost, itemName, machineById, machineName, recipesFor } from '../core/db';
import { headroom, perMachineRate, plan, type Plan, type PlanOptions, type Target } from '../core/planner';
import { fmt, type Factory } from '../core/factory';
import { costText, DestChip, ItemChip, ItemPicker, NumberInput, Rate, UtilBar, uid, usePersistent } from './common';

interface Props {
  purity: Purity;
  railCapacity: number;
  railName: string;
  onCreateFactory: (f: Factory) => void;
  focusItem?: (item: ItemId) => void;
  planRequest?: { item: ItemId; n: number };
  onPlanConsumed?: () => void;
}

export function Calculator({ purity, railCapacity, railName, onCreateFactory, focusItem, planRequest, onPlanConsumed }: Props) {
  const [targets, setTargets] = usePersistent<Target[]>('calc.targets', [{ item: 'rotor', rate: 10 }]);
  const [choice, setChoice] = usePersistent<Record<ItemId, string | null>>('calc.choice', {});
  const [view, setView] = useState<'table' | 'tree'>('table');
  useEffect(() => {
    if (!planRequest) return;
    setTargets([{ item: planRequest.item, rate: 10 }]);
    onPlanConsumed?.();
  }, [planRequest?.n]); // eslint-disable-line

  const opts: PlanOptions = { recipeChoice: choice, purity, railCapacity };
  const result = useMemo(() => plan(targets, opts), [targets, choice, purity, railCapacity]); // eslint-disable-line

  const updateTarget = (i: number, t: Partial<Target>) => setTargets(targets.map((x, j) => (j === i ? { ...x, ...t } : x)));

  const extractorLines = result.lines.filter((l) => machineById.get(l.recipe.machine)?.kind === 'extractor');
  const targetItems = new Set(result.targets.map((t) => t.item));
  const maxStage = Math.max(0, ...result.lines.map((l) => l.stage));

  // flow order: raw resources first, desired products last
  const stages = Array.from({ length: maxStage + 1 }, (_, n) => result.lines.filter((l) => l.stage === n));

  // where does each item go?
  const consumers = new Map<ItemId, { item: ItemId; rate: number }[]>();
  for (const l of result.lines) {
    for (const f of l.inputs) consumers.set(f.item, [...(consumers.get(f.item) ?? []), { item: l.item, rate: f.rate }]);
  }
  const stageLabel = (n: number) => {
    if (n === 0) return `Stufe 1 · Rohstoffe${result.imports.length ? ' & Import' : ''}`;
    return `Stufe ${n + 1}${n === maxStage ? ' · Ziel' : ''}`;
  };

  // how far the targets can grow with the machines that are needed anyway
  const scale = headroom(result);
  const scaled = (rate: number) => Math.floor(rate * scale * 1000 + 1e-6) / 1000;
  const cost = buildCost(result.totalMachines);

  const toFactory = () => {
    onCreateFactory({
      name: 'Plan: ' + result.targets.map((t) => `${fmt(t.rate)} ${itemName(t.item)}`).join(', '),
      groups: result.lines.map((l) => ({
        id: uid(),
        recipeId: l.recipe.id,
        count: l.machines,
        purity: l.recipe.purityDependent ? purity : undefined,
      })),
      sources: result.imports.map((i) => ({ id: uid(), item: i.item, rate: Math.ceil(i.rate) })),
    });
  };

  return (
    <div className="stack">
      <section className="card">
        <h2>Was möchtest du produzieren?</h2>
        <div className="targets">
          {targets.map((t, i) => (
            <div className="target-row" key={i}>
              <ItemPicker value={t.item} onChange={(item) => updateTarget(i, { item })} />
              <label className="rate-input">
                <NumberInput value={t.rate} onChange={(rate) => updateTarget(i, { rate })} />
                <span>/min</span>
              </label>
              <button className="icon" title="Entfernen" onClick={() => setTargets(targets.filter((_, j) => j !== i))}>
                ✕
              </button>
              <MinHint rate={t.rate} perMachine={perMachineRate(t.item, opts)} onApply={(rate) => updateTarget(i, { rate })} />
            </div>
          ))}
        </div>
        <div className="row">
          <button onClick={() => setTargets([...targets, { item: 'titanium-bar', rate: 60 }])}>+ Ziel hinzufügen</button>
          {Object.keys(choice).length > 0 && (
            <button className="ghost" onClick={() => setChoice({})}>
              Rezeptwahl zurücksetzen
            </button>
          )}
        </div>
      </section>

      {result.cycle && <div className="alert bad">Kreislauf in den Rezepten: {result.cycle.map(itemName).join(' → ')}</div>}

      {(result.lines.length > 0 || result.imports.length > 0) && (
        <>
          <section className="stats">
            <Stat label="Maschinen gesamt" value={String([...result.totalMachines.values()].reduce((a, b) => a + b, 0))} />
            <Stat label="Strom" value={`${fmt(result.totalPower)} MW${result.unknownPower ? ' +?' : ''}`} />
            <Stat label="Produktionsstufen" value={String(maxStage + 1)} />
            <Stat label="Rail-Tier" value={`${railName} (${railCapacity}/min)`} />
          </section>

          <section className="card">
            <div className="row spread">
              <h2>Benötigte Maschinen</h2>
              <div className="row">
                <div className="seg">
                  <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
                    Tabelle
                  </button>
                  <button className={view === 'tree' ? 'on' : ''} onClick={() => setView('tree')}>
                    Baum
                  </button>
                </div>
                <button className="primary" onClick={toFactory}>
                  → Als Fabrik übernehmen
                </button>
              </div>
            </div>

            {scale > 1.005 && (
              <div className="headroom">
                Diese Maschinen schaffen bis zu{' '}
                <b>{result.targets.map((t) => `${fmt(scaled(t.rate), 2)}/min ${itemName(t.item)}`).join(' + ')}</b>, ohne dass du mehr bauen musst.
                <button className="link" onClick={() => setTargets(targets.map((t) => ({ ...t, rate: scaled(t.rate) })))}>
                  Menge übernehmen
                </button>
              </div>
            )}

            {view === 'table' ? (
              <div className="table-wrap">
                <table className="plan">
                  <thead>
                    <tr>
                      <th>Produkt</th>
                      <th>Maschine / Rezept</th>
                      <th>Benötigt (Input)</th>
                      <th className="r">Maschinen</th>
                      <th>Auslastung</th>
                      <th className="r">Menge</th>
                      <th>Geht an</th>
                      <th className="r">Rails</th>
                      <th className="r">Strom</th>
                    </tr>
                  </thead>
                  {stages.map((stageLines, n) => (
                    <tbody key={n}>
                      {(stageLines.length > 0 || (n === 0 && result.imports.length > 0)) && (
                        <tr className="stage-row">
                          <td colSpan={9}>{stageLabel(n)}</td>
                        </tr>
                      )}
                      {n === 0 &&
                        result.imports.map((f) => (
                          <tr key={f.item} className={targetItems.has(f.item) ? 'target-line' : ''}>
                            <td>
                              <a className="item-link" onClick={() => focusItem?.(f.item)}>
                                {itemName(f.item)}
                              </a>
                            </td>
                            <td>
                              {recipesFor.has(f.item) ? (
                                <RecipeSelect item={f.item} value={null} onChange={(v) => setChoice({ ...choice, [f.item]: v })} />
                              ) : (
                                <span className="muted small">Kein Rezept bekannt</span>
                              )}
                            </td>
                            <td className="muted small">extern liefern</td>
                            <td className="r muted">–</td>
                            <td />
                            <td className="r">
                              <b>
                                <Rate v={f.rate} />
                              </b>
                            </td>
                            <td className="chips">
                              {(consumers.get(f.item) ?? []).map((c) => (
                                <DestChip key={c.item} item={c.item} rate={c.rate} />
                              ))}
                            </td>
                            <td className="r">{Math.ceil(f.rate / railCapacity - 1e-7)}</td>
                            <td className="r muted">–</td>
                          </tr>
                        ))}
                      {stageLines.map((l) => {
                        const isTarget = targetItems.has(l.item);
                        const extractor = machineById.get(l.recipe.machine)?.kind === 'extractor';
                        return (
                          <tr key={l.item} className={isTarget ? 'target-line' : ''}>
                            <td>
                              {isTarget && <span className="target-mark">★ </span>}
                              <a className="item-link" onClick={() => focusItem?.(l.item)}>
                                {itemName(l.item)}
                              </a>
                              {l.recipe.uncertain && (
                                <span className="warn-dot" title={l.recipe.note ?? 'Werte unsicher'}>
                                  ?
                                </span>
                              )}
                            </td>
                            <td>
                              <RecipeSelect item={l.item} value={choice[l.item]} onChange={(v) => setChoice({ ...choice, [l.item]: v })} />
                            </td>
                            <td className="chips">
                              {extractor ? (
                                <span className="muted small">Abbau{l.recipe.purityDependent ? ` (${purityLabel[purity]})` : ''}</span>
                              ) : (
                                l.inputs.map((f) => <ItemChip key={f.item} item={f.item} rate={f.rate} />)
                              )}
                            </td>
                            <td className="r">
                              <b className="big">{l.machines}×</b> <small className="muted">({fmt(l.machinesExact, 2)})</small>
                            </td>
                            <td>
                              <UtilBar value={l.utilization} />
                            </td>
                            <td className="r">
                              <b>
                                <Rate v={l.rate} />
                              </b>
                              {l.machinesExact < 1 - 1e-6 && (
                                <div className="min-note" title="Eine Maschine schafft bei 100 % Auslastung so viel">
                                  (1 Maschine: {fmt(l.perMachine, 2)}/min)
                                </div>
                              )}
                            </td>
                            <td className="chips">
                              {(consumers.get(l.item) ?? []).map((c) => (
                                <DestChip key={c.item} item={c.item} rate={c.rate} />
                              ))}
                              {isTarget && <span className="chip goal">Ziel ({fmt(result.targets.filter((t) => t.item === l.item).reduce((a, t) => a + t.rate, 0), 2)}/min)</span>}
                            </td>
                            <td className={`r ${l.railsOut > 1 ? 'warn' : ''}`} title={`${fmt(l.rate)}/min bei ${railCapacity}/min pro Rail`}>
                              {l.railsOut}
                            </td>
                            <td className="r">{l.power == null ? '?' : `${fmt(l.power)} MW`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
            ) : (
              <FlowTree result={result} consumers={consumers} purity={purity} />
            )}
          </section>

          <section className="grid2">
            <div className="card">
              <h2>Rohstoffe &amp; Extraktoren</h2>
              <table>
                <thead>
                  <tr>
                    <th>Rohstoff</th>
                    <th className="r">Bedarf</th>
                    <th>Extraktor</th>
                    <th className="r">Anzahl</th>
                  </tr>
                </thead>
                <tbody>
                  {extractorLines.map((l) => (
                    <tr key={l.item}>
                      <td>{itemName(l.item)}</td>
                      <td className="r">
                        <Rate v={l.rate} />
                      </td>
                      <td>
                        {machineName(l.recipe.machine)}
                        {l.recipe.purityDependent && <small className="muted"> ({purityLabel[purity]})</small>}
                      </td>
                      <td className="r">
                        <b>{l.machines}×</b> <small className="muted">({fmt(l.machinesExact, 2)})</small>
                      </td>
                    </tr>
                  ))}
                  {result.imports.map((f) => (
                    <tr key={f.item}>
                      <td>{itemName(f.item)}</td>
                      <td className="r">
                        <Rate v={f.rate} />
                      </td>
                      <td colSpan={2} className="muted">
                        {recipesFor.has(f.item) ? 'Import (Rezept abgewählt)' : 'Kein Rezept bekannt – extern liefern'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h2>Maschinen nach Typ</h2>
              <table>
                <tbody>
                  {[...result.totalMachines]
                    .sort((a, b) => (machineById.get(a[0])?.tier ?? 0) - (machineById.get(b[0])?.tier ?? 0))
                    .map(([m, n]) => {
                      const p = machineById.get(m)?.power;
                      return (
                        <tr key={m}>
                          <td>{machineName(m)}</td>
                          <td className="r">
                            <b>{n}×</b>
                          </td>
                          <td className="r muted">{p == null ? '? MW' : `${fmt(p * n)} MW`}</td>
                          <td className="r muted cost">{costText(buildCost([[m, n]]))}</td>
                        </tr>
                      );
                    })}
                  <tr>
                    <td colSpan={4}>
                      <b>Baukosten gesamt:</b> {costText(cost)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/** Hint when the target is below what a single machine produces at full load. */
function MinHint({ rate, perMachine, onApply }: { rate: number; perMachine?: number; onApply: (rate: number) => void }) {
  if (!perMachine || rate <= 0 || rate >= perMachine - 1e-6) return null;
  return (
    <span className="min-hint">
      1 Maschine schafft {fmt(perMachine, 2)}/min, du nutzt sie nur zu {fmt((rate / perMachine) * 100, 0)} %
      <button className="link" onClick={() => onApply(Math.round(perMachine * 1000) / 1000)}>
        auf {fmt(perMachine, 2)}/min setzen
      </button>
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function RecipeSelect({ item, value, onChange }: { item: ItemId; value: string | null | undefined; onChange: (v: string | null) => void }) {
  const options = recipesFor.get(item) ?? [];
  const current = value === null ? '__import' : (value ?? options[0]?.id);
  return (
    <select className="recipe-select" value={current} onChange={(e) => onChange(e.target.value === '__import' ? null : e.target.value)}>
      {options.map((r) => (
        <option key={r.id} value={r.id}>
          {machineName(r.machine)}
          {r.alternate ? ' – Alternative' : ''} · {r.inputs.length ? r.inputs.map((i) => `${i.amount} ${itemName(i.item)}`).join(' + ') : 'Abbau'} → {r.outputs[0].amount} in {r.time}s
        </option>
      ))}
      <option value="__import">Nicht produzieren (Import)</option>
    </select>
  );
}

/**
 * Merged "waterfall" tree: every item appears once with its total rate and
 * machine count. Inputs come before the products they feed. Items are indented
 * by production stage: all raw resources on the left, products further right.
 */
function FlowTree({
  result,
  consumers,
  purity,
}: {
  result: Plan;
  consumers: Map<ItemId, { item: ItemId; rate: number }[]>;
  purity: Purity;
}) {
  const lineByItem = new Map(result.lines.map((l) => [l.item, l]));
  const importByItem = new Map(result.imports.map((f) => [f.item, f]));
  const targetRate = new Map<ItemId, number>();
  for (const t of result.targets) targetRate.set(t.item, (targetRate.get(t.item) ?? 0) + t.rate);

  // post-order DFS from the targets: inputs first, each item once
  const order: ItemId[] = [];
  const seen = new Set<ItemId>();
  const visit = (item: ItemId) => {
    if (seen.has(item)) return;
    seen.add(item);
    for (const f of lineByItem.get(item)?.inputs ?? []) visit(f.item);
    order.push(item);
  };
  for (const t of result.targets) visit(t.item);

  return (
    <div className="tree">
      {order.map((item) => {
        const l = lineByItem.get(item);
        const imp = importByItem.get(item);
        const isTarget = targetRate.has(item);
        const m = l ? machineById.get(l.recipe.machine) : undefined;
        const rate = l?.rate ?? imp?.rate ?? 0;
        return (
          <div
            key={item}
            className={`tree-head${isTarget ? ' target-line' : ''}${l?.inputs.length ? ' has-children' : ''}`}
            style={{ marginLeft: (l?.stage ?? 0) * 26 }}
          >
            <span className="caret">{l?.inputs.length ? '▸' : '•'}</span>
            {isTarget && <span className="target-mark">★ </span>}
            <b>{itemName(item)}</b> <Rate v={rate} />
            {l && m && (
              <span className="muted">
                {' '}
                · {l.machines}× {machineName(m.id)} ({fmt(l.machinesExact, 2)}){l.recipe.purityDependent ? `, ${purityLabel[purity]}` : ''}
              </span>
            )}
            {!l && <span className="muted"> · Import</span>}
            {(consumers.get(item) ?? []).length > 0 && (
              <span className="tree-to">
                {' '}
                → {(consumers.get(item) ?? []).map((c) => `${itemName(c.item)} (${fmt(c.rate, 2)}/min)`).join(', ')}
              </span>
            )}
            {isTarget && <span className="tree-to"> → Ziel ({fmt(targetRate.get(item)!, 2)}/min)</span>}
          </div>
        );
      })}
    </div>
  );
}
