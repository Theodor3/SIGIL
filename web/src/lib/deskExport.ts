import { deskJSON, type DeskArgs } from './deskTables';

// Project each row explicitly at the call site. Never forward a whole imported file.
export function saveDesk(...args:DeskArgs) {
  const [kind] = args;
  const payload = deskJSON(args);
  const url = URL.createObjectURL(new Blob([payload], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'sigil-' + kind + '.desk.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
