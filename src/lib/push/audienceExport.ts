import { strToU8, zipSync } from 'fflate';
import type { AudienceUser } from './audience';

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const documentRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';

const columns = [
  ['Nome', 30],
  ['E-mail', 36],
  ['WhatsApp', 20],
  ['Data do cadastro', 20],
  ['Notificações push', 21],
  ['Dispositivos inscritos', 23],
  ['Já fez pedido', 18],
  ['Última compra', 19],
  ['Dias sem comprar', 21],
  ['Preço médio da garrafa (R$)', 29],
  ['Ticket médio (R$)', 22],
  ['Situação do cadastro', 25],
] as const;

const registrationLabels: Record<AudienceUser['registration_status'], string> = {
  account: 'Conta cadastrada',
  pending: 'Pré-cadastro',
  converted: 'Veio do pré-cadastro',
};

function numericValue(value: string | number | null) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function encodeCell(value: string | number | null, reference: string, heading: boolean) {
  if (value == null) return '';
  if (typeof value === 'number') return `<c r="${reference}"><v>${value}</v></c>`;

  // Inline strings keep phone numbers as text and prevent contacts from becoming formulas.
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const style = heading ? ' s="1"' : '';
  return `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${text}</t></is></c>`;
}

export function createAudienceWorkbook(users: AudienceUser[]) {
  const rows = [
    columns.map(([label]) => label),
    ...users.map((user) => [
      user.user_name,
      user.user_email,
      user.user_phone,
      user.registered_at.slice(0, 10),
      user.notifications_enabled ? 'Habilitadas' : 'Não habilitadas',
      user.device_count,
      user.has_orders ? 'Sim' : 'Não',
      user.last_order_at?.slice(0, 10) ?? null,
      user.days_without_purchase,
      numericValue(user.average_bottle_price),
      numericValue(user.average_order_ticket),
      registrationLabels[user.registration_status],
    ]),
  ];
  const widths = columns.map(([, width], index) => (
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
  )).join('');
  const sheetRows = rows.map((row, index) => {
    const rowNumber = index + 1;
    const cells = row.map((value, column) => (
      encodeCell(value, String.fromCharCode(65 + column) + rowNumber, index === 0)
    )).join('');
    return `<row r="${rowNumber}">${cells}</row>`;
  }).join('');

  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="${contentTypes}">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    </Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${packageRelationships}">
      <Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${spreadsheet}" xmlns:r="${documentRelationships}">
      <bookViews><workbookView/></bookViews>
      <sheets><sheet name="Clientes" sheetId="1" r:id="rId1"/></sheets>
    </workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${packageRelationships}">
      <Relationship Id="rId1" Type="${documentRelationships}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${documentRelationships}/styles" Target="styles.xml"/>
    </Relationships>`),
    'xl/styles.xml': strToU8(`<styleSheet xmlns="${spreadsheet}">
      <fonts count="2">
        <font><sz val="11"/><name val="Calibri"/></font>
        <font><b/><sz val="11"/><name val="Calibri"/></font>
      </fonts>
      <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="2">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
      </cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${spreadsheet}">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${widths}</cols><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:L${rows.length}"/>
    </worksheet>`),
  });
}
