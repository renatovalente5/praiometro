// O MOSTRADOR da marca: n pontos num semicírculo (o caminho do sol), acesos até à nota,
// e o sol pousado na nota, na cor do veredicto. Os pontos debaixo do sol não se desenham.
import { useMemo } from 'react';
import Svg, { Circle } from 'react-native-svg';
import { Cor, useTema } from '../marca';

type Props = {
  nota: number | null;
  cor: Cor;
  n?: number;
  rp?: number;
  rs?: number;
  largura: number;
  on?: string;   // cor dos pontos acesos (por omissão a do tema)
  off?: string;
};

export function Mostrador({ nota, cor, n = 25, rp = 2.2, rs = 6.2, largura, on, off }: Props) {
  const t = useTema();
  const pontos = useMemo(() => {
    const r = 40, cy = 50;
    const k = nota == null ? -1 : (nota / 100) * (n - 1);
    let xs: number | null = null, ys = 0;
    if (k >= 0) {
      const a0 = Math.PI * (1 - k / (n - 1));
      xs = 50 + r * Math.cos(a0); ys = cy - r * Math.sin(a0);
    }
    const lista: { x: number; y: number; aceso: boolean }[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1 - i / (n - 1));
      const x = 50 + r * Math.cos(a), y = cy - r * Math.sin(a);
      if (xs != null && Math.hypot(x - xs, y - ys) < rs + rp * 1.4) continue;
      lista.push({ x, y, aceso: i <= k });
    }
    return { lista, sol: xs == null ? null : { x: xs, y: ys } };
  }, [nota, n, rp, rs]);
  return (
    <Svg width={largura} height={largura * 0.56} viewBox="0 0 100 56">
      {pontos.lista.map((p, i) => (
        <Circle key={i} cx={p.x} cy={p.y} r={rp} fill={p.aceso ? on ?? t.dialOn : off ?? t.dialOff} />
      ))}
      {pontos.sol && <Circle cx={pontos.sol.x} cy={pontos.sol.y} r={rs} fill={t.ver[cor].sol} />}
    </Svg>
  );
}
