// Texto na letra da marca (Onest). Os pesos são famílias próprias: no Android, uma letra
// de fora não muda de peso com o fontWeight.
import { Text, TextProps, TextStyle } from 'react-native';
import { LETRA, useTema } from '../marca';

type Peso = keyof typeof LETRA;
type Props = TextProps & { peso?: Peso; tamanho?: number; cor?: string; numeros?: boolean; altura?: number; espaco?: number };

export function T({ peso = 'medium', tamanho = 17, cor, numeros, altura, espaco, style, ...resto }: Props) {
  const t = useTema();
  const s: TextStyle = {
    fontFamily: LETRA[peso],
    fontSize: tamanho,
    color: cor ?? t.tinta,
    lineHeight: altura ?? Math.round(tamanho * 1.3),
    letterSpacing: espaco ?? (tamanho >= 24 ? -tamanho * 0.025 : 0),
    fontVariant: numeros ? ['tabular-nums', 'lining-nums'] : undefined,
  };
  return <Text maxFontSizeMultiplier={1.6} {...resto} style={[s, style]} />;
}
