// MAPA: Portugal desenhado na própria app (a CAOP), com as praias todas e a nota de hoje das que estão no ecrã.
// Abre com o país inteiro: o continente e, ao lado, os Açores e a Madeira em caixas. Um toque numa região, numa
// caixa ou num atalho aproxima; só então se pede a nota de hoje, e só das praias à vista (src/mapa/notas.ts).
// As melhores levam um pino com a nota; a folha de baixo lista as do ecrã, das melhores para as piores.
//
// Os gestos correm no fio da interface (gesture-handler + reanimated, que já vêm com o expo-router): durante o
// gesto, o desenho desliza e muda de escala com uma transformação; quando pára, a vista nova fica escrita e o
// mapa redesenha-se, nítido, com os pontos outra vez do tamanho certo.
import * as Location from 'expo-location';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import {
  GestureDetector, useExclusiveGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { IconePerto, IconeVoltar } from '../../src/componentes/Icones';
import { T } from '../../src/componentes/Texto';
import { Tema, useTema } from '../../src/marca';
import { CoresDoMapa, Desenho, Vista } from '../../src/mapa/Desenho';
import { FolhaDoMapa, LinhaDoMapa } from '../../src/mapa/Folha';
import {
  CAIXAS_ILHAS, CAIXA_DA_REGIAO, Caixa, Folha, GEO, GRUPOS_ACORES, PAIS, PONTOS_DA, Ponto, VISTAS, caixaDe, folhaDe,
  projetar, regiaoPerto,
} from '../../src/mapa/geometria';
import { LOTE, buscarNotas, escolherLote, lerGuardadas, notaDe, precisaDeNota, vaga } from '../../src/mapa/notas';
import { PRAIAS, REGIOES, distancia, maisPerto } from '../../src/praias';
import { palavra } from '../../src/textos';

const NOME: Record<Folha, string> = { continente: 'Portugal', acores: 'Açores', madeira: 'Madeira' };
const REGIOES_CONTINENTE = REGIOES.filter((r) => r !== 'Açores' && r !== 'Madeira');
const MIN_KM = 6; // a vista mais perto: 6 km de largura

type Visivel = Ponto & { sx: number; sy: number };
type Aqui = { x: number; y: number; la: number; lo: number; f: Folha };

function coresDe(t: Tema): CoresDoMapa {
  const sol = { verde: t.ver.verde.sol, amarelo: t.ver.amarelo.sol, vermelho: t.ver.vermelho.sol };
  return t.escuro
    ? { terra: '#12293A', terraFora: '#0A1D2A', linha: '#2A4A60', caixa: 'rgba(18,48,68,0.55)', pontoMar: '#CFE3F1', pontoRio: '#6F9AB6', sol }
    : { terra: '#FFFFFF', terraFora: '#E6EDF2', linha: '#C3D2DC', caixa: 'rgba(234,243,248,0.7)', pontoMar: '#0B3954', pontoRio: '#6F9AB6', sol };
}

function vistaDe(f: Folha): Caixa {
  return f === 'continente' ? PAIS : VISTAS[f];
}

function km(d: number) {
  return d < 1 ? 'a menos de 1 km' : 'a ' + Math.round(d) + ' km';
}

export default function Mapa() {
  const t = useTema();
  const ins = useSafeAreaInsets();
  const focado = useIsFocused();
  const cores = useMemo(() => coresDe(t), [t]);

  const [tam, setTam] = useState<{ W: number; H: number } | null>(null);
  const [folha, setFolha] = useState<Folha>('continente');
  const [regiao, setRegiao] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  const [altura, setAltura] = useState<'baixa' | 'media' | 'aberta'>('baixa');
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [aCarregar, setACarregar] = useState(false);
  const [semRede, setSemRede] = useState(false);
  const [limite, setLimite] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [aqui, setAqui] = useState<Aqui | null>(null);
  const [aviso, setAviso] = useState('');
  const [reduzir, setReduzir] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduzir).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduzir);
    return () => sub.remove();
  }, []);

  // ——— as medidas: a cápsula dos separadores flutua por cima da folha, a folha por cima do mapa
  const base = Math.max(ins.bottom, 12) + 74;
  const ALTURAS = useMemo(() => ({ baixa: base + 118, media: base + 250, aberta: tam ? Math.round(tam.H * 0.72) : 520 }), [base, tam]);
  const alturaPx = ALTURAS[altura];
  // O que conta como «à vista» não muda quando se abre a folha para ler a lista: abri-la não pode encolher a lista.
  const alturaVer = altura === 'aberta' ? ALTURAS.media : alturaPx;
  const folgaCima = ins.top + 62;

  const tamRef = useRef(tam);
  tamRef.current = tam;
  const encaixar = useCallback((c: Caixa, alt: number): Vista => {
    const { W, H } = tamRef.current!;
    const alto = Math.max(140, H - folgaCima - alt);
    const s = Math.min((W - 28) / c[2], alto / c[3]);
    const w = W / s;
    return { x: c[0] + c[2] / 2 - w / 2, y: c[1] + c[3] / 2 - (folgaCima + alto / 2) / s, w };
  }, [folgaCima]);

  const aoMedir = (e: LayoutChangeEvent) => {
    const { width: W, height: H } = e.nativeEvent.layout;
    if (!W || !H) return;
    if (tam && tam.W === W && tam.H === H) return;
    tamRef.current = { W, H };
    setTam({ W, H });
    if (!vista) setVista(encaixar(PAIS, base + 118));
  };

  // ——— o nível: o país (sem notas) ou uma zona (com notas). A Madeira cabe sempre no nível da zona.
  const escala = tam && vista ? tam.W / vista.w : 1;
  const s0 = tam ? tam.W / encaixar(vistaDe(folha), folha === 'madeira' ? ALTURAS.media : ALTURAS.baixa).w : 1;
  const nivel: 'pais' | 'regiao' = folha === 'madeira' || escala > s0 * 1.35 ? 'regiao' : 'pais';

  const vis = useMemo<Visivel[]>(() => {
    if (!tam || !vista) return [];
    const sc = tam.W / vista.w, baixo = tam.H - alturaVer, out: Visivel[] = [];
    for (const q of PONTOS_DA[folha]) {
      const sx = (q.x - vista.x) * sc, sy = (q.y - vista.y) * sc;
      if (sx > 0 && sx < tam.W && sy > folgaCima - 10 && sy < baixo) out.push({ ...q, sx, sy });
    }
    return out;
  }, [tam, vista, folha, alturaVer, folgaCima]);

  // ——— os pinos: as melhores primeiro; quando dois se tocam, fica o melhor; a escolhida tem sempre pino
  const pinos = useMemo<Visivel[]>(() => {
    if (nivel !== 'regiao' || !tam) return [];
    const nota = (q: Visivel) => notaDe(q.id)?.nota ?? -1;
    const cand = vis.filter((q) => q.id !== escolhida && notaDe(q.id)?.nota != null).sort((a, b) => nota(b) - nota(a));
    const esc = vis.find((q) => q.id === escolhida);
    if (esc) cand.unshift(esc);
    const postos: Visivel[] = [];
    for (const q of cand) {
      if (q !== esc && (q.sx < 20 || q.sx > tam.W - 20)) continue;
      if (postos.some((o) => Math.abs(o.sx - q.sx) < 36 && Math.abs(o.sy - q.sy) < 26)) continue;
      postos.push(q);
      if (postos.length >= 24) break;
    }
    return postos;
    // a versão das notas muda o que há para mostrar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vis, versao, escolhida, nivel, tam]);

  // ——— a nota de hoje das praias à vista: meio segundo depois de o mapa parar, até 30, espalhadas pelo ecrã
  const ultimaVista = useRef<Vista | null>(null);
  useEffect(() => {
    if (!focado || nivel !== 'regiao' || !vis.length || limite || !tam) return;
    let vivo = true;
    const tm = setTimeout(async () => {
      await lerGuardadas();
      if (!vivo) return;
      const agora = Date.now();
      const faltam = vis.filter((q) => precisaDeNota(q.id, agora));
      setVersao((v) => v + 1);
      if (!faltam.length) { setACarregar(false); return; }
      // Uma vista nova pode usar a vaga toda. A mesma vista, a completar-se sozinha, só usa o que sobra acima de 50,
      // para quem muda de zona não ficar à espera (a vaga enche outra vez ao fim de um minuto).
      const continuar = tentativa > 0 && ultimaVista.current === vista;
      ultimaVista.current = vista;
      const { praias: vagas, esperar } = vaga(agora);
      const podem = continuar ? vagas - 50 : vagas;
      if (podem <= 0) {
        if (!continuar) setACarregar(true);
        setTimeout(() => { if (vivo) setTentativa((n) => n + 1); }, Math.max(continuar ? 5000 : 0, esperar));
        return;
      }
      const comNotaAqui = vis.filter((q) => !precisaDeNota(q.id, agora));
      const lote = escolherLote(faltam, comNotaAqui, { x: tam.W / 2, y: (folgaCima + tam.H - alturaVer) / 2 }, Math.min(LOTE, podem));
      setACarregar(true);
      const r = await buscarNotas(lote.map((q) => q.p));
      setACarregar(false);
      setVersao((v) => v + 1);
      if (r === 'limite') { setLimite(true); return; }
      setSemRede(r === 'sem-rede');
      // Ainda há praias sem nota no ecrã: continua devagar, enquanto o mapa estiver parado aqui.
      if (r === 'ok' && vivo && faltam.length > lote.length) {
        setTimeout(() => { if (vivo) setTentativa((n) => n + 1); }, 5000);
      }
    }, 500);
    return () => { vivo = false; clearTimeout(tm); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, nivel, folha, alturaVer, limite, tentativa, focado, tam]);

  // ——— ir para uma vista: animada (a transformação vai até lá e depois fica escrita) ou de uma vez
  const k = useSharedValue(1), tx = useSharedValue(0), ty = useSharedValue(0);
  const vistaRef = useRef(vista);
  vistaRef.current = vista;

  useLayoutEffect(() => {
    k.value = 1; tx.value = 0; ty.value = 0;
  }, [vista, k, tx, ty]);

  const confirmar = useCallback((v: Vista) => setVista(v), []);

  const limitar = useCallback((v: Vista, f: Folha): Vista => {
    const c = vistaDe(f);
    const w = Math.min(Math.max(v.w, MIN_KM), c[2] * 1.6);
    const { W, H } = tamRef.current!;
    const h = (w * H) / W;
    let cx = v.x + v.w / 2, cy = v.y + (v.w * H) / W / 2;
    cx = Math.min(Math.max(cx, c[0]), c[0] + c[2]);
    cy = Math.min(Math.max(cy, c[1]), c[1] + c[3]);
    return { x: cx - w / 2, y: cy - h / 2, w };
  }, []);

  const animarPara = useCallback((alvo: Vista) => {
    const V = vistaRef.current, tm = tamRef.current;
    if (!V || !tm || reduzir) { setVista(alvo); return; }
    const sAlvo = tm.W / alvo.w;
    const kT = V.w / alvo.w, xT = sAlvo * (V.x - alvo.x), yT = sAlvo * (V.y - alvo.y);
    const dur = { duration: 420 };
    k.value = withTiming(kT, dur, (acabou) => { if (acabou) scheduleOnRN(confirmar, alvo); });
    tx.value = withTiming(xT, dur);
    ty.value = withTiming(yT, dur);
  }, [reduzir, k, tx, ty, confirmar]);

  // ——— gestos: arrastar, beliscar, toque duplo, toque
  const folhaRef = useRef(folha);
  folhaRef.current = folha;
  const fimDoGesto = useCallback((kv: number, x: number, y: number) => {
    const V = vistaRef.current, tm = tamRef.current;
    if (!V || !tm) return;
    const s2 = (tm.W / V.w) * kv;
    const nova = { x: V.x - x / s2, y: V.y - y / s2, w: V.w / kv };
    const presa = limitar(nova, folhaRef.current);
    if (Math.abs(presa.x - nova.x) + Math.abs(presa.y - nova.y) + Math.abs(presa.w - nova.w) > 0.01) animarPara(presa);
    else confirmar(nova);
  }, [limitar, animarPara, confirmar]);

  const tocarRef = useRef<(x: number, y: number) => void>(() => {});
  const duploRef = useRef<(x: number, y: number) => void>(() => {});
  const tocarJS = useCallback((x: number, y: number) => tocarRef.current(x, y), []);
  const duploJS = useCallback((x: number, y: number) => duploRef.current(x, y), []);

  const k0 = useSharedValue(1), tx0 = useSharedValue(0), ty0 = useSharedValue(0), fx0 = useSharedValue(0), fy0 = useSharedValue(0);
  const pincar = useSharedValue(false), refazer = useSharedValue(false), ativos = useSharedValue(0);
  const kMin = useSharedValue(0.1), kMax = useSharedValue(20);
  useEffect(() => {
    if (!vista) return;
    kMin.value = vista.w / (vistaDe(folha)[2] * 1.6);
    kMax.value = vista.w / MIN_KM;
  }, [vista, folha, kMin, kMax]);

  const pan = usePanGesture(useMemo(() => ({
    onActivate: () => {
      'worklet';
      cancelAnimation(k); cancelAnimation(tx); cancelAnimation(ty);
      tx0.value = tx.value; ty0.value = ty.value; ativos.value += 1;
    },
    onUpdate: (e: { translationX: number; translationY: number }) => {
      'worklet';
      if (pincar.value) return;
      if (refazer.value) { tx0.value = tx.value - e.translationX; ty0.value = ty.value - e.translationY; refazer.value = false; }
      tx.value = tx0.value + e.translationX;
      ty.value = ty0.value + e.translationY;
    },
    onDeactivate: () => {
      'worklet';
      ativos.value -= 1;
      if (ativos.value <= 0) { ativos.value = 0; scheduleOnRN(fimDoGesto, k.value, tx.value, ty.value); }
    },
  }), [fimDoGesto, k, tx, ty, tx0, ty0, pincar, refazer, ativos]));

  const pinca = usePinchGesture(useMemo(() => ({
    onActivate: (e: { focalX: number; focalY: number }) => {
      'worklet';
      cancelAnimation(k); cancelAnimation(tx); cancelAnimation(ty);
      pincar.value = true; ativos.value += 1;
      k0.value = k.value; tx0.value = tx.value; ty0.value = ty.value; fx0.value = e.focalX; fy0.value = e.focalY;
    },
    onUpdate: (e: { scale: number; focalX: number; focalY: number }) => {
      'worklet';
      const kk = Math.min(Math.max(k0.value * e.scale, kMin.value), kMax.value);
      const r = kk / k0.value;
      tx.value = e.focalX - r * (fx0.value - tx0.value);
      ty.value = e.focalY - r * (fy0.value - ty0.value);
      k.value = kk;
    },
    onDeactivate: () => {
      'worklet';
      pincar.value = false; refazer.value = true;
      ativos.value -= 1;
      if (ativos.value <= 0) { ativos.value = 0; scheduleOnRN(fimDoGesto, k.value, tx.value, ty.value); }
    },
  }), [fimDoGesto, k, tx, ty, k0, tx0, ty0, fx0, fy0, pincar, refazer, ativos, kMin, kMax]));

  const duplo = useTapGesture(useMemo(() => ({
    numberOfTaps: 2,
    maxDelay: 250, // o toque simples espera menos por um segundo toque
    onActivate: (e: { x: number; y: number }) => { 'worklet'; scheduleOnRN(duploJS, e.x, e.y); },
  }), [duploJS]));
  const simples = useTapGesture(useMemo(() => ({
    onActivate: (e: { x: number; y: number }) => { 'worklet'; scheduleOnRN(tocarJS, e.x, e.y); },
  }), [tocarJS]));
  const toques = useExclusiveGestures(duplo, simples);
  const gesto = useSimultaneousGestures(pan, pinca, toques);

  const transformacao = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: k.value }],
  }));

  // ——— mudar de folha, de zona, e voltar
  const mudarFolha = useCallback((f: Folha) => {
    const alt = f === 'madeira' ? 'media' : 'baixa';
    setFolha(f); setRegiao(null); setEscolhida(null); setAltura(alt); setLimite(false);
    setVista(encaixar(vistaDe(f), ALTURAS[alt]));
  }, [encaixar, ALTURAS]);

  const irRegiao = useCallback((r: string) => {
    if (r === 'Açores') return mudarFolha('acores');
    if (r === 'Madeira') return mudarFolha('madeira');
    setRegiao(r); setEscolhida(null); setAltura('media');
    animarPara(encaixar(CAIXA_DA_REGIAO[r], ALTURAS.media));
  }, [mudarFolha, animarPara, encaixar, ALTURAS]);

  const irGrupo = useCallback((nome: string) => {
    const g = GRUPOS_ACORES.find((x) => x.nome === nome)!;
    setRegiao(nome); setEscolhida(null); setAltura('media');
    animarPara(encaixar(caixaDe(PONTOS_DA.acores.filter((q) => g.tem(q.x)), 6), ALTURAS.media));
  }, [animarPara, encaixar, ALTURAS]);

  const voltar = useCallback(() => {
    setEscolhida(null);
    if (folha !== 'continente' && !(folha === 'acores' && regiao)) { mudarFolha('continente'); return; }
    // daqui só se volta à vista inteira do continente ou dos Açores (da Madeira vai-se sempre para Portugal)
    setRegiao(null); setAltura('baixa');
    animarPara(encaixar(vistaDe(folha), ALTURAS.baixa));
  }, [folha, regiao, mudarFolha, animarPara, encaixar, ALTURAS]);

  const escolher = useCallback((id: string) => {
    setEscolhida((e) => (e === id ? null : id));
    setAltura((a) => (a === 'baixa' ? 'media' : a));
  }, []);

  // ——— «Perto de mim»: a localização fica no telemóvel; só serve para escolher o que se mostra
  const irPerto = useCallback(async () => {
    setAviso('');
    try {
      let st = await Location.getForegroundPermissionsAsync();
      if (st.status !== 'granted') st = await Location.requestForegroundPermissionsAsync();
      if (st.status !== 'granted') { setAviso('Para isto, dá acesso à localização nas Definições.'); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const la = pos.coords.latitude, lo = pos.coords.longitude;
      const vizinhas = maisPerto(la, lo, 8);
      const f = folhaDe(vizinhas[0]);
      const longe = distancia(la, lo, vizinhas[0].la, vizinhas[0].lo) > 80;
      const pts = vizinhas.filter((p) => folhaDe(p) === f).map((p) => projetar(f, p.la, p.lo));
      const eu = projetar(f, la, lo);
      if (longe) setAviso('Estás longe das praias da lista: mostro as mais perto.');
      else pts.push({ x: eu.x - 30, y: eu.y - 30 }, { x: eu.x + 30, y: eu.y + 30 });
      setAqui(longe ? null : { ...eu, la, lo, f });
      const alt = 'media';
      if (f !== folha) { setFolha(f); setLimite(false); }
      setRegiao('Perto de ti'); setEscolhida(null); setAltura(alt);
      const alvo = encaixar(caixaDe(pts, 4), ALTURAS[alt]);
      if (f !== folha) setVista(alvo);
      else animarPara(alvo);
    } catch {
      setAviso('Não consegui saber onde estás.');
    }
  }, [folha, encaixar, animarPara, ALTURAS]);

  // ——— tocar no mapa: num pino ou num ponto escolhe a praia; no país, uma região ou uma caixa aproxima
  tocarRef.current = (x: number, y: number) => {
    if (!vista || !tam) return;
    const sc = tam.W / vista.w, qx = vista.x + x / sc, qy = vista.y + y / sc;
    if (nivel === 'regiao') {
      const pino = pinos.find((q) => Math.abs(q.sx - x) < 22 && Math.abs(q.sy - y) < 16);
      if (pino) return escolher(pino.id);
      let melhor: Visivel | null = null, d = 18 * 18;
      for (const q of vis) {
        const e = (q.sx - x) ** 2 + (q.sy - y) ** 2;
        if (e < d) { d = e; melhor = q; }
      }
      if (melhor) escolher(melhor.id);
      return;
    }
    if (folha === 'continente') {
      for (const f of ['acores', 'madeira'] as const) {
        const c = CAIXAS_ILHAS[f], v = VISTAS[f], h = (v[3] * c.w) / v[2];
        if (qx > c.x - 8 && qx < c.x + c.w + 8 && qy > c.y - 8 && qy < c.y + h + 8 + 34 / sc) return mudarFolha(f);
      }
      const r = regiaoPerto(qx, qy);
      if (r) irRegiao(r);
      return;
    }
    if (folha === 'acores') {
      let melhor: Ponto | null = null, d = Infinity;
      for (const q of PONTOS_DA.acores) {
        const e = (q.x - qx) ** 2 + (q.y - qy) ** 2;
        if (e < d) { d = e; melhor = q; }
      }
      const g = melhor && GRUPOS_ACORES.find((x) => x.tem(melhor!.x));
      if (g) irGrupo(g.nome);
    }
  };
  duploRef.current = (x: number, y: number) => {
    if (!vista || !tam) return;
    const sc = tam.W / vista.w, qx = vista.x + x / sc, qy = vista.y + y / sc, s2 = sc * 2;
    animarPara(limitar({ x: qx - x / s2, y: qy - y / s2, w: vista.w / 2 }, folha));
  };

  // ——— a folha de baixo
  const nomeDaZona = useMemo(() => {
    if (nivel === 'pais') return NOME[folha];
    if (regiao === 'Perto de ti') return regiao;
    const cs = new Set(vis.map((q) => q.p.c || '')), rs = new Set(vis.map((q) => q.p.r));
    if (vis.length && cs.size === 1 && [...cs][0]) return [...cs][0];
    if (regiao && (!REGIOES.includes(regiao) || vis.filter((q) => q.p.r === regiao).length >= vis.length * 0.6)) return regiao;
    if (rs.size === 1) return [...rs][0];
    if (rs.size === 2) return [...rs].join(' e ');
    return folha === 'continente' ? 'Continente' : NOME[folha];
  }, [nivel, folha, regiao, vis]);

  const comNota = nivel === 'regiao' ? vis.filter((q) => notaDe(q.id)) : [];
  const dias = comNota.filter((q) => notaDe(q.id)!.cor === 'verde').length;
  let sub: string;
  if (nivel === 'pais') sub = (folha === 'continente' ? PRAIAS.length : PONTOS_DA[folha].length) + ' praias';
  else if (!vis.length) sub = 'Nenhuma praia nesta parte do mapa';
  else if (comNota.length === vis.length) sub = (dias ? dias + ' das ' : 'Nenhuma das ') + vis.length + ' com dia de praia hoje';
  else if (comNota.length) sub = (dias ? dias : 'Nenhuma') + ' com dia de praia · ' + comNota.length + ' de ' + vis.length + ' com nota';
  else if (aCarregar) sub = 'A ver a nota de hoje…';
  else if (semRede) sub = 'Sem rede: as notas aparecem quando voltar';
  else sub = vis.length + ' praias à vista';

  const chips: { texto: string; fazer: () => void }[] = [];
  if (nivel === 'pais' && folha === 'continente') for (const r of REGIOES) chips.push({ texto: r, fazer: () => irRegiao(r) });
  if (nivel === 'pais' && folha === 'acores') for (const g of GRUPOS_ACORES) chips.push({ texto: g.nome, fazer: () => irGrupo(g.nome) });

  const linhas: LinhaDoMapa[] = [];
  if (nivel === 'regiao') {
    const perto = regiao === 'Perto de ti' && aqui && aqui.f === folha;
    const dist = (q: Visivel) => (perto ? distancia(aqui!.la, aqui!.lo, q.p.la, q.p.lo) : 0);
    const esc = vis.find((q) => q.id === escolhida);
    const ordem = comNota.filter((q) => q !== esc)
      .sort((a, b) => ((notaDe(b.id)!.nota ?? -1) - (notaDe(a.id)!.nota ?? -1)) || dist(a) - dist(b));
    for (const q of (esc ? [esc] : []).concat(ordem.slice(0, 40))) {
      const n = notaDe(q.id);
      const sitio = [q.p.c, q.p.m ? null : 'rio'].filter(Boolean).join(' · ');
      linhas.push({
        p: q.p,
        nota: n ? { cor: n.cor, nota: n.nota } : undefined,
        sub: perto ? [sitio, km(dist(q))].filter(Boolean).join(' · ') : undefined,
        escolhida: q === esc,
      });
    }
  }
  const vazio = aviso || (nivel === 'regiao' && vis.length && !linhas.length && !aCarregar && !limite
    ? (semRede ? 'Sem rede. Quando voltar, os pontos ganham a cor do dia.' : 'Aproxima o mapa para veres a nota de hoje.')
    : undefined);

  const voltarVisivel = !(folha === 'continente' && !regiao && nivel === 'pais');
  const voltarTexto = folha === 'acores' && regiao ? 'Açores' : 'Portugal';

  return (
    <View style={[s.ecra, { backgroundColor: t.fundo }]} onLayout={aoMedir}>
      {tam && vista ? (
        <GestureDetector gesture={gesto}>
          <View style={StyleSheet.absoluteFill} collapsable={false}>
            <Animated.View style={[StyleSheet.absoluteFill, s.origem, transformacao]}>
              <View accessible accessibilityRole="image" style={StyleSheet.absoluteFill}
                accessibilityLabel={'Mapa de ' + nomeDaZona + ', ' + (nivel === 'pais' ? sub : vis.length + ' praias à vista')}>
                <Desenho folha={folha} vista={vista} W={tam.W} H={tam.H} regiao={regiao} nivel={nivel}
                  corDe={(id) => notaDe(id)?.cor ?? null} versao={versao} cores={cores} />
              </View>

              {nivel === 'pais' && folha === 'continente' ? (
                <>
                  {REGIOES_CONTINENTE.map((r) => {
                    const [x, y] = GEO.rotulos[r];
                    return (
                      <Rotulo key={r} x={(x - vista.x) * escala} y={(y - vista.y) * escala} nome={r}
                        n={PRAIAS.filter((p) => p.r === r).length} t={t} />
                    );
                  })}
                  {(['acores', 'madeira'] as const).map((f) => {
                    const c = CAIXAS_ILHAS[f], v = VISTAS[f], h = (v[3] * c.w) / v[2];
                    return (
                      <Rotulo key={f} x={(c.x + c.w / 2 - vista.x) * escala} y={(c.y + h + 6 - vista.y) * escala + 12} nome={NOME[f]}
                        n={PONTOS_DA[f].length} t={t} />
                    );
                  })}
                </>
              ) : null}

              {aqui && aqui.f === folha && nivel === 'regiao' ? (
                <View pointerEvents="none" style={[s.aqui, { left: (aqui.x - vista.x) * escala - 9, top: (aqui.y - vista.y) * escala - 9 }]} />
              ) : null}

              {pinos.map((q) => {
                const n = notaDe(q.id);
                const nao = n?.cor === 'vermelho';
                const sel = q.id === escolhida;
                return (
                  <View key={q.id + (sel ? '*' : '')}
                    accessible accessibilityRole="button"
                    accessibilityLabel={q.p.n + (n ? ', ' + (n.nota ?? '') + ', ' + palavra(n.cor, 0) : '')}
                    accessibilityState={{ selected: sel }}
                    accessibilityActions={[{ name: 'activate' }]}
                    onAccessibilityAction={() => escolher(q.id)}
                    onAccessibilityTap={() => escolher(q.id)}
                    style={[s.pino, nao && s.pinoNao, {
                      left: q.sx - (nao ? 13 : 17), top: q.sy - (nao ? 10 : 12),
                      backgroundColor: n ? t.ver[n.cor].sol : t.carta, borderColor: sel ? t.marca : t.carta,
                      borderWidth: sel ? 3 : 2,
                    }]}>
                    <T peso="extrabold" tamanho={nao ? 11 : 12.5} altura={nao ? 14 : 16} numeros cor="#0E1B24" maxFontSizeMultiplier={1.2}>
                      {n && n.nota != null ? String(n.nota) : '–'}
                    </T>
                  </View>
                );
              })}
            </Animated.View>
          </View>
        </GestureDetector>
      ) : null}

      <View style={[s.topo, { top: ins.top + 8 }]} pointerEvents="box-none">
        {voltarVisivel ? (
          <Pressable onPress={voltar} accessibilityRole="button" accessibilityLabel={'Voltar a ' + voltarTexto}
            style={({ pressed }) => [s.voltar, { backgroundColor: t.capsula, borderColor: t.borda }, pressed && { opacity: 0.8 }]}>
            <IconeVoltar cor={t.marca} tamanho={18} />
            <T peso="bold" tamanho={15} cor={t.marca}>{voltarTexto}</T>
          </Pressable>
        ) : <View />}
        <Pressable onPress={irPerto} accessibilityRole="button" accessibilityLabel="As melhores perto de mim"
          style={({ pressed }) => [s.redondo, { backgroundColor: t.capsula, borderColor: t.borda }, pressed && { opacity: 0.8 }]}>
          <IconePerto cor={t.marca} />
        </Pressable>
      </View>

      {aCarregar ? (
        <View pointerEvents="none" style={[s.carregar, { top: ins.top + 60, backgroundColor: t.carta, borderColor: t.borda }]}>
          <T peso="semibold" tamanho={13} cor={t.tinta2}>A ver a nota de hoje…</T>
        </View>
      ) : null}

      <FolhaDoMapa
        altura={alturaPx}
        base={base}
        aberta={altura === 'aberta'}
        reduzir={reduzir}
        titulo={nomeDaZona}
        sub={sub}
        chips={chips}
        linhas={linhas}
        vazio={vazio || undefined}
        acao={limite ? { texto: 'Ver as notas aqui', fazer: () => { setLimite(false); setTentativa((n) => n + 1); } } : undefined}
        subir={() => setAltura((a) => (a === 'baixa' ? 'media' : 'aberta'))}
        descer={() => setAltura((a) => (a === 'aberta' ? 'media' : 'baixa'))}
        alternar={() => setAltura((a) => (a === 'aberta' ? (nivel === 'pais' ? 'baixa' : 'media') : 'aberta'))}
      />
    </View>
  );
}

function Rotulo({ x, y, nome, n, t }: { x: number; y: number; nome: string; n: number; t: Tema }) {
  const sombra = { textShadowColor: t.fundo, textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } };
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.rotulo, { left: x - 70, top: y - 10 }]}>
      <T peso="bold" tamanho={13} altura={16} cor={t.marca} style={[{ textAlign: 'center' }, sombra]} maxFontSizeMultiplier={1.2}>{nome}</T>
      <T tamanho={11} altura={14} cor={t.tinta3} style={[{ textAlign: 'center' }, sombra]} maxFontSizeMultiplier={1.2}>{n} praias</T>
    </View>
  );
}

const s = StyleSheet.create({
  ecra: { flex: 1, overflow: 'hidden' },
  origem: { transformOrigin: 'left top' },
  topo: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  voltar: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 44, paddingLeft: 10, paddingRight: 16, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  redondo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  carregar: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 12, height: 30, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  rotulo: { position: 'absolute', width: 140, alignItems: 'center' },
  pino: { position: 'absolute', minWidth: 34, height: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0B3954', shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  pinoNao: { minWidth: 26, height: 20, paddingHorizontal: 4, borderRadius: 10, shadowOpacity: 0, elevation: 0 },
  aqui: { position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: '#1A73E8', borderWidth: 3, borderColor: '#FFFFFF' },
});
