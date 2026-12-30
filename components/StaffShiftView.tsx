import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Coffee,
  Loader2,
  Minus,
  Package,
  Plus,
  Search,
  Send,
  Store,
  User as UserIcon,
  RefreshCw
} from 'lucide-react';
import { toast } from 'sonner';

interface ShiftItem {
  id: string;
  name: string;
  category: string;
  imageUrl?: string;
}

interface ShiftContextData {
  linkId: string;
  sectionId: string;
  sectionName: string;
  sectionType: string;
  managerName: string;
  storeName: string;
  storeLogo?: string;
  items: ShiftItem[];
}

interface StaffShiftViewProps {
  token: string;
}

const QUICK_NEEDS_CHIPS = [
  'Gelo',
  'Guardanapo',
  'Embalagem / Saco',
  'Óleo',
  'Gás',
  'Ketchup / Molhos',
  'Troco em moedas',
  'Detergente / Limpeza'
];

export const StaffShiftView: React.FC<StaffShiftViewProps> = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [context, setContext] = useState<ShiftContextData | null>(null);

  const [activeMode, setActiveMode] = useState<'WASTE' | 'LEFTOVER' | 'NEEDS'>('WASTE');
  const [staffName, setStaffName] = useState(() => {
    try {
      return localStorage.getItem('shift_staff_name') || '';
    } catch {
      return '';
    }
  });
  const [needsNotes, setNeedsNotes] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [wasteQty, setWasteQty] = useState<Record<string, number>>({});
  const [usedQty, setUsedQty] = useState<Record<string, number>>({});
  const [leftoverQty, setLeftoverQty] = useState<Record<string, string>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<{
    staffName: string;
    wasteCount: number;
    leftoverCount: number;
    hasNeeds: boolean;
  } | null>(null);

  const fetchShiftContext = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const resp = await fetch(`/api/shift-link/${encodeURIComponent(token)}`);
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Link inválido ou expirado.');
      }
      setContext(data);
    } catch (e: any) {
      setLoadError(e.message || 'Não foi possível carregar os dados do turno.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShiftContext();
  }, [token]);

  const filteredItems = useMemo(() => {
    if (!context?.items) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return context.items;
    return context.items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.category || '').toLowerCase().includes(q)
    );
  }, [context?.items, searchTerm]);

  const groupedItems = useMemo(() => {
    const order: string[] = [];
    const map: Record<string, ShiftItem[]> = {};
    filteredItems.forEach((it) => {
      const cat = it.category?.trim() || 'Geral';
      if (!map[cat]) {
        map[cat] = [];
        order.push(cat);
      }
      map[cat].push(it);
    });
    return order.map((cat) => [cat, map[cat]] as [string, ShiftItem[]]);
  }, [filteredItems]);

  const adjustCounter = (
    setter: React.Dispatch<React.SetStateAction<Record<string, number>>>,
    itemId: string,
    delta: number
  ) => {
    setter((prev) => {
      const next = Math.max(0, (prev[itemId] || 0) + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const appendNeedChip = (chip: string) => {
    setNeedsNotes((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return `Precisa de ${chip.toLowerCase()}`;
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return prev;
      return `${trimmed}\n• Precisa de ${chip.toLowerCase()}`;
    });
  };

  const totalWasteUnits = useMemo(
    () =>
      Object.values(wasteQty).reduce<number>((acc, v) => acc + Number(v || 0), 0) +
      Object.values(usedQty).reduce<number>((acc, v) => acc + Number(v || 0), 0),
    [wasteQty, usedQty]
  );

  const totalLeftoverEntries = useMemo(
    () =>
      Object.values(leftoverQty).filter((v) => {
        const num = parseFloat(String(v).replace(',', '.'));
        return !isNaN(num) && num >= 0 && String(v).trim() !== '';
      }).length,
    [leftoverQty]
  );

  const handleSubmit = async () => {
    const cleanName = staffName.trim();
    if (!cleanName) {
      toast.error('Digite seu nome no topo da tela para identificar o turno.');
      return;
    }

    if (!context) return;

    const wasteEntries: Array<{ itemId: string; itemName: string; qty: number; kind: 'WASTE' | 'USED' }> = [];
    Object.entries(wasteQty).forEach(([itemId, rawQty]) => {
      const qty = Number(rawQty || 0);
      if (qty > 0) {
        const found = context.items.find((i) => i.id === itemId);
        if (found) wasteEntries.push({ itemId, itemName: found.name, qty, kind: 'WASTE' });
      }
    });
    Object.entries(usedQty).forEach(([itemId, rawQty]) => {
      const qty = Number(rawQty || 0);
      if (qty > 0) {
        const found = context.items.find((i) => i.id === itemId);
        if (found) wasteEntries.push({ itemId, itemName: found.name, qty, kind: 'USED' });
      }
    });

    const leftoverEntries: Array<{ itemId: string; itemName: string; qty: number }> = [];
    Object.entries(leftoverQty).forEach(([itemId, rawVal]) => {
      if (String(rawVal).trim() === '') return;
      const num = parseFloat(String(rawVal).replace(',', '.'));
      if (!isNaN(num) && num >= 0) {
        const found = context.items.find((i) => i.id === itemId);
        if (found) leftoverEntries.push({ itemId, itemName: found.name, qty: num });
      }
    });

    const cleanNeeds = needsNotes.trim();
    if (!cleanNeeds && wasteEntries.length === 0 && leftoverEntries.length === 0) {
      toast.error('Anote pelo menos uma perda/utilizado, sobra ou recado do que precisa.');
      return;
    }

    setIsSubmitting(true);
    try {
      try {
        localStorage.setItem('shift_staff_name', cleanName);
      } catch {}

      const resp = await fetch(`/api/shift-link/${encodeURIComponent(token)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffName: cleanName,
          needsNotes: cleanNeeds,
          wasteItems: wasteEntries,
          leftoverItems: leftoverEntries
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        throw new Error(data.error || 'Erro ao enviar anotações.');
      }

      toast.success('Anotações enviadas para a gerente!');
      setSubmittedSummary({
        staffName: cleanName,
        wasteCount: wasteEntries.length,
        leftoverCount: leftoverEntries.length,
        hasNeeds: Boolean(cleanNeeds)
      });
      setNeedsNotes('');
      setWasteQty({});
      setUsedQty({});
      setLeftoverQty({});
    } catch (e: any) {
      toast.error(e.message || 'Falha ao enviar para o sistema.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex flex-col items-center justify-center p-6 text-slate-600">
        <Loader2 className="w-10 h-10 text-orange-500 animate-spin mb-4" />
        <p className="text-xs font-black uppercase tracking-widest text-slate-400">
          Abrindo turno...
        </p>
      </div>
    );
  }

  if (loadError || !context) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 text-white flex flex-col items-center justify-center p-6">
        <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 bg-rose-500/15 text-rose-400 rounded-2xl flex items-center justify-center mx-auto">
            <AlertTriangle size={32} />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-black uppercase tracking-tight">Link Indisponível</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {loadError || 'Este link de turno expirou ou foi desativado pelo gerente.'}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchShiftContext}
            className="w-full min-h-[44px] py-3 px-4 bg-white/10 hover:bg-white/15 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all"
          >
            <RefreshCw size={16} />
            Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  if (submittedSummary) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-slate-100 shadow-xl text-center space-y-6">
          <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 size={42} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-slate-800 uppercase tracking-tight">
              Enviado com Sucesso!
            </h1>
            <p className="text-sm text-slate-500">
              Suas anotações de <strong>{context.sectionName}</strong> já estão disponíveis para{' '}
              <strong>{context.managerName}</strong> aplicar na contagem sem somar valor financeiro.
            </p>
          </div>

          <div className="bg-slate-50 rounded-2xl p-4 text-left space-y-1.5 text-xs text-slate-600 border border-slate-100">
            <p>
              <strong>Funcionário:</strong> {submittedSummary.staffName}
            </p>
            <p>
              <strong>Perdas / Utilizados:</strong> {submittedSummary.wasteCount} item(ns)
            </p>
            <p>
              <strong>Sobras contadas:</strong> {submittedSummary.leftoverCount} item(ns)
            </p>
            <p>
              <strong>Recado de reposição:</strong> {submittedSummary.hasNeeds ? 'Sim' : 'Nenhum'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSubmittedSummary(null)}
            className="w-full min-h-[48px] py-4 px-5 bg-slate-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all"
          >
            Enviar Nova Anotação
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-800 flex flex-col">
      {/* Compact Top App Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
              {context.storeLogo ? (
                <img src={context.storeLogo} alt={context.storeName} className="w-full h-full object-cover" />
              ) : (
                <Store size={20} />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black text-slate-900 uppercase tracking-tight truncate">
                {context.sectionName}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {context.storeName} · Gerente {context.managerName}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold text-orange-700 whitespace-nowrap shrink-0">
            Turno
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-5 pb-32 space-y-5">
        {/* Identification */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <label className="text-xs font-bold text-slate-600 flex items-center gap-2">
            <UserIcon size={14} className="text-orange-600" />
            Seu Nome no Turno
          </label>
          <input
            type="text"
            value={staffName}
            onChange={(e) => setStaffName(e.target.value)}
            placeholder="Ex: Maria, João..."
            className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-sm text-slate-800 outline-none focus:border-orange-500 transition-colors"
          />
        </section>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-2 bg-slate-200/70 p-1.5 rounded-2xl">
          <button
            type="button"
            onClick={() => setActiveMode('WASTE')}
            className={`min-h-[44px] px-2 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-tight flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
              activeMode === 'WASTE'
                ? 'bg-white text-rose-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertTriangle size={14} />
            Perda / Uso {totalWasteUnits > 0 ? `(${totalWasteUnits})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('LEFTOVER')}
            className={`min-h-[44px] px-2 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-tight flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
              activeMode === 'LEFTOVER'
                ? 'bg-white text-indigo-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package size={14} />
            Sobra {totalLeftoverEntries > 0 ? `(${totalLeftoverEntries})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('NEEDS')}
            className={`min-h-[44px] px-2 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-tight flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
              activeMode === 'NEEDS'
                ? 'bg-white text-amber-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList size={14} />
            Precisa {needsNotes.trim() ? '•' : ''}
          </button>
        </div>

        {/* Tab: Needs */}
        {activeMode === 'NEEDS' && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            <div>
              <h2 className="text-sm font-black text-slate-800 uppercase tracking-tight">
                O que precisa / Faltas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Anote materiais, ingredientes ou troco que estão acabando para a gerente providenciar.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {QUICK_NEEDS_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => appendNeedChip(chip)}
                  className="min-h-[40px] px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition-colors"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <textarea
              value={needsNotes}
              onChange={(e) => setNeedsNotes(e.target.value)}
              rows={5}
              placeholder="Ex: Acabou o gelo, precisa de guardanapo e 1 pacote de ketchup..."
              className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:border-amber-500 resize-none"
            />
          </section>
        )}

        {/* Search for WASTE or LEFTOVER */}
        {activeMode !== 'NEEDS' && (
          <>
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar produto (ex: pastel, coca, salgado)..."
                className="w-full min-h-[44px] pl-11 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 outline-none focus:border-orange-500"
              />
            </div>

            {activeMode === 'WASTE' && (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 text-xs text-rose-800">
                Marque abaixo o que foi <strong>Desperdício</strong> (caiu/estragou) ou{' '}
                <strong>Utilizado</strong> (consumo interno). Esses itens serão descontados sem somar valor de venda.
              </div>
            )}

            {activeMode === 'LEFTOVER' && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5 text-xs text-indigo-800">
                Informe a quantidade exata que <strong>sobrou</strong> no final do turno. A gerente receberá a contagem pronta para aplicar no fechamento.
              </div>
            )}

            {groupedItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400 font-bold">
                Nenhum item encontrado para esta aba.
              </div>
            ) : (
              <div className="space-y-5">
                {groupedItems.map(([cat, items]) => (
                  <div key={cat} className="space-y-2.5">
                    <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest px-1">
                      {cat} · {items.length}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {items.map((item) => {
                        const wCount = wasteQty[item.id] || 0;
                        const uCount = usedQty[item.id] || 0;
                        const lVal = leftoverQty[item.id] ?? '';

                        return (
                          <div
                            key={item.id}
                            className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Package size={18} className="text-slate-400" />
                                )}
                              </div>
                              <span className="font-black text-sm text-slate-800 uppercase truncate">
                                {item.name}
                              </span>
                            </div>

                            {activeMode === 'WASTE' ? (
                              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                                {/* Desperdício */}
                                <div className="bg-rose-50/70 border border-rose-200/80 rounded-xl p-2 flex flex-col gap-1.5">
                                  <span className="text-[10px] font-black uppercase text-rose-700 flex items-center gap-1">
                                    <AlertTriangle size={11} /> Desperdício
                                  </span>
                                  <div className="flex items-center justify-between gap-1">
                                    <button
                                      type="button"
                                      onClick={() => adjustCounter(setWasteQty, item.id, -1)}
                                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-rose-200 text-rose-600 flex items-center justify-center active:scale-95"
                                    >
                                      <Minus size={16} />
                                    </button>
                                    <span className="font-black text-base tabular-nums text-rose-800">
                                      {wCount}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => adjustCounter(setWasteQty, item.id, 1)}
                                      className="min-w-[44px] min-h-[44px] rounded-xl bg-rose-600 text-white flex items-center justify-center active:scale-95"
                                    >
                                      <Plus size={16} />
                                    </button>
                                  </div>
                                </div>

                                {/* Utilizado */}
                                <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-2 flex flex-col gap-1.5">
                                  <span className="text-[10px] font-black uppercase text-amber-800 flex items-center gap-1">
                                    <Coffee size={11} /> Utilizado
                                  </span>
                                  <div className="flex items-center justify-between gap-1">
                                    <button
                                      type="button"
                                      onClick={() => adjustCounter(setUsedQty, item.id, -1)}
                                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-amber-200 text-amber-700 flex items-center justify-center active:scale-95"
                                    >
                                      <Minus size={16} />
                                    </button>
                                    <span className="font-black text-base tabular-nums text-amber-900">
                                      {uCount}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => adjustCounter(setUsedQty, item.id, 1)}
                                      className="min-w-[44px] min-h-[44px] rounded-xl bg-amber-600 text-white flex items-center justify-center active:scale-95"
                                    >
                                      <Plus size={16} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                                <span className="text-xs font-bold text-slate-600 uppercase">
                                  Qtd que sobrou:
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  value={lVal}
                                  onChange={(e) =>
                                    setLeftoverQty((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-28 min-h-[44px] px-3 bg-indigo-50/70 border-2 border-indigo-200 rounded-xl font-black text-center text-base text-indigo-800 outline-none focus:border-indigo-500 tabular-nums"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Sticky Bottom Submit Bar (respecting <= 15% viewport height) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 p-3 pb-safe">
        <div className="max-w-4xl mx-auto">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="w-full min-h-[48px] py-3.5 px-5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-[0.98] transition-all disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Send size={18} />
            )}
            Enviar Anotações do Turno
          </button>
        </div>
      </div>
    </div>
  );
};
