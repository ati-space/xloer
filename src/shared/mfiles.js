// What Xloer takes from a project's card in M-Files, by the names of its fields.

import { parseDay, dayText } from './instruments.js';

export const MF_TYPE = 'Proje';
export const MF_CLASS = 'Test Hizmetleri Proje';
export const MF_TITLE = 'Proje Başlığı';

// What the user may type here before M-Files' own window opens with it.
export const MF_FIELDS = [
  { name: 'Proje Adı', type: 'text', must: true },
  { name: 'Müşteri', type: 'text' },
  { name: 'Teklif No', type: 'text' },
  { name: 'Teklif Tarihi', type: 'date' },
  { name: 'Talep Tarihi', type: 'date' },
  { name: 'Numune Kabul Tarihi', type: 'date' },
];

// The report classes there, per kind of report, and the field with the number.
export const MF_REPORT = {
  akredite: { cls: 'Akredite Rapor', no: 'Akredite Rapor No' },
  accredited: { cls: 'Akredite Rapor', no: 'Akredite Rapor No' },
  'akredite-olmayan': { cls: 'Rapor', no: 'Rapor Nosu' },
  'non-accredited': { cls: 'Rapor', no: 'Rapor Nosu' },
};

export const valueOf = (props, name) => props?.find((p) => p.name === name)?.value?.trim() ?? '';

// { customer, info } as Xloer keeps them; only what the card has.
export function factsFrom(props) {
  const day = parseDay(valueOf(props, 'Numune Kabul Tarihi').split(' ')[0]);
  const orderNo = valueOf(props, 'Teklif No');
  return { customer: valueOf(props, 'Müşteri'), info: { ...(day && { received: dayText(day) }), ...(orderNo && { orderNo }) } };
}
