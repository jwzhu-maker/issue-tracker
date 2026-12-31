import {getCellAddress, getOrderOfSiblings, insertElementMarkupAccordingToOrderOfSiblings} from 'write-excel-file/utility';

// Use the writer's extension API to keep these elements in Excel's required XML order.
// The Issues sheet gets filter buttons on its header row.
export function workbookFeatures(issueCount=null) {
  const sheetFile = 'xl/worksheets/sheet{id}.xml';
  const stylesFile = 'xl/styles.xml';
  const insertStyle = (xml, markup) => insertElementMarkupAccordingToOrderOfSiblings(
    xml, markup, getOrderOfSiblings(stylesFile, 'styleSheet'), 'styleSheet');
  return [{files: {transform: {
    [sheetFile]: {transform(xml, sheet) {
      if (issueCount===null || sheet.sheet !== 'Issues') return xml;
      const last = getCellAddress(issueCount, issueHeaders.length - 1);
      return insertElementMarkupAccordingToOrderOfSiblings(xml, `<autoFilter ref="A1:${last}"/>`,
        getOrderOfSiblings(sheetFile, 'worksheet'), 'worksheet');
    }},
    [stylesFile]: {transform(xml) {
      // Supply Excel's named Normal style for spreadsheet readers that require it.
      xml = insertStyle(xml, '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>');
      return insertStyle(xml, '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>');
    }},
  }}}];
}
