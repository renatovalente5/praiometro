// As tuas praias: guardadas no telemóvel, até 15 (o mesmo limite do site), pela coordenada.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Praia, idDe, praiaPorId } from './praias';

const CHAVE = 'pm:favoritos';
export const LIMITE = 15;

let cache: string[] | null = null;
const ouvintes = new Set<(ids: string[]) => void>();

async function ler(): Promise<string[]> {
  if (cache) return cache;
  try {
    const v = await AsyncStorage.getItem(CHAVE);
    const guardados: string[] = v ? JSON.parse(v) : [];
    // A que se juntou a outra passa para a que fica (o praiaPorId segue o campo j),
    // e a mesma praia duas vezes fica uma só.
    const atuais = [...new Set(guardados.map((id) => {
      const p = praiaPorId(id);
      return p ? idDe(p) : id;
    }))];
    cache = atuais;
    if (atuais.length !== guardados.length || atuais.some((x, i) => x !== guardados[i])) {
      AsyncStorage.setItem(CHAVE, JSON.stringify(atuais)).catch(() => {});
    }
  } catch {
    cache = [];
  }
  return cache as string[];
}

async function gravar(ids: string[]) {
  cache = ids;
  ouvintes.forEach((f) => f(ids));
  await AsyncStorage.setItem(CHAVE, JSON.stringify(ids)).catch(() => {});
}

export function useFavoritos() {
  const [ids, setIds] = useState<string[]>(cache ?? []);
  useEffect(() => {
    let vivo = true;
    ler().then((v) => vivo && setIds(v));
    ouvintes.add(setIds);
    return () => { vivo = false; ouvintes.delete(setIds); };
  }, []);
  const tem = useCallback((p: Praia) => ids.includes(idDe(p)), [ids]);
  const alternar = useCallback(async (p: Praia): Promise<'posta' | 'tirada' | 'cheio'> => {
    const atual = await ler();
    const id = idDe(p);
    if (atual.includes(id)) { await gravar(atual.filter((x) => x !== id)); return 'tirada'; }
    if (atual.length >= LIMITE) return 'cheio';
    await gravar([...atual, id]);
    return 'posta';
  }, []);
  const praias = ids.map(praiaPorId).filter(Boolean) as Praia[];
  return { ids, praias, tem, alternar };
}
