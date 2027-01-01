<script setup>
const props = defineProps({
  selectedCell: String,
  sheetWidth: Number,
  sheetColumns: Array,
  columnWidths: Array,
  rowHeights: Object,
  activeTopic: Object,
  title: String,
  columns: Array,
  rows: Array,
  locatedLatestCell: String,
  activeTopicId: String,
  hideMode: Boolean,
  hideSelection: Object,
  imagesByCell: Object,
  statusText: String,
  user: Object,
  editorDirective: Object,
  fixedCellAuthor: Function,
  cellAuthor: Function,
  cellEditedAt: Function,
  formatEditedAt: Function,
  isCellHidden: Function,
  displayCellValue: Function,
  cellKey: Function
});

defineEmits(["resize-column", "resize-row", "update-title", "update-header", "select-cell", "paste", "keydown", "input", "dblclick", "touchend"]);

// 编辑器指令继续由工作台维护，保留图片、草稿和焦点处理。
const vCellEditor = {
  mounted(el, binding) { props.editorDirective.mounted(el, binding); },
  updated(el, binding) { props.editorDirective.updated(el, binding); }
};
</script>

<template>
  <div class="formula-bar">
    <span class="name-box">{{ selectedCell }}</span>
    <span class="formula-symbol">fx</span>
    <input value="点击单元格编辑内容" readonly aria-label="公式栏提示">
  </div>
  <div class="sheet-scroll">
    <table class="workbench-sheet" :style="{ width: `${sheetWidth}px` }">
      <colgroup>
        <col class="col-row-number">
        <col v-for="(_, index) in sheetColumns" :key="index" :style="{ width: `${columnWidths[index]}px` }">
      </colgroup>
      <thead>
        <tr class="column-letters" :style="{ height: `${rowHeights.letters || 26}px` }">
          <th class="row-number"></th>
          <th v-for="(_, index) in sheetColumns" :key="index">{{ String.fromCharCode(65 + index) }}<span class="column-resize-handle" @mousedown="$emit('resize-column', index, $event)"></span>
            <span class="row-resize-handle" @mousedown="$emit('resize-row', 0, $event)"></span>
          </th>
        </tr>
        <tr class="sheet-title-row" :style="{ height: `${rowHeights.title || 30}px` }">
          <th class="row-number">1</th>
          <th :colspan="sheetColumns.length" class="sheet-title-cell">
            <template v-if="fixedCellAuthor(0, 0)">
              <span class="cell-author">{{ fixedCellAuthor(0, 0) }}</span>
              <span class="cell-edited-at">{{ formatEditedAt(activeTopic?.cellEditedAt?.['0:0']) }}：</span>
            </template>
            <input :value="title" aria-label="表格标题" @input="$emit('update-title', $event.target.value)">
            <span class="row-resize-handle" @mousedown="$emit('resize-row', 1, $event)"></span>
          </th>
        </tr>
        <tr class="sheet-header" :style="{ height: `${rowHeights.header || 28}px` }">
          <th class="row-number">2</th>
          <th v-for="(_, index) in sheetColumns" :key="index">
            <template v-if="index < 7 && fixedCellAuthor(1, index)">
              <span class="cell-author">{{ fixedCellAuthor(1, index) }}</span>
              <span class="cell-edited-at">{{ formatEditedAt(activeTopic?.cellEditedAt?.[`1:${index}`]) }}：</span>
            </template>
            <input v-if="index < 7" :value="columns[index]" :aria-label="`第 ${index + 1} 列标题`" @input="$emit('update-header', index, $event.target.value)">
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, rowIndex) in rows" :key="rowIndex" :style="{ height: `${rowHeights[rowIndex + 2] || 28}px` }">
          <td class="row-number">{{ rowIndex + 3 }}</td>
          <td v-for="(_, cellIndex) in sheetColumns" :key="cellIndex" :data-office-row="rowIndex + 2" :data-office-column="cellIndex" :class="{ 'is-selected': selectedCell === `${String.fromCharCode(65 + cellIndex)}${rowIndex + 3}`, 'is-latest-located': locatedLatestCell === `${activeTopicId}:${rowIndex + 2}:${cellIndex}`, 'is-hide-selected': hideMode && hideSelection[`${rowIndex + 2}:${cellIndex}`] }" @click="$emit('select-cell', rowIndex + 2, cellIndex)">
            <template v-if="cellAuthor(rowIndex, cellIndex)">
              <span class="cell-author">{{ cellAuthor(rowIndex, cellIndex) }}</span>
              <span class="cell-edited-at">{{ formatEditedAt(cellEditedAt(rowIndex, cellIndex)) }}：</span>
            </template>
            <div class="cell-content">
              <div class="cell-editor" :contenteditable="hideMode || isCellHidden(rowIndex + 2, cellIndex) ? 'false' : 'true'" role="textbox" :aria-label="`${sheetColumns[cellIndex]} 第 ${rowIndex + 3} 行`" v-cell-editor="{ row: rowIndex + 2, column: cellIndex, value: displayCellValue(rowIndex + 2, cellIndex), images: isCellHidden(rowIndex + 2, cellIndex) ? [] : imagesByCell[cellKey(rowIndex + 2, cellIndex)] }" @paste="$emit('paste', $event, rowIndex + 2, cellIndex)" @keydown="$emit('keydown', $event, rowIndex + 2, cellIndex)" @input="$emit('input', $event, rowIndex + 2, cellIndex)" @dblclick="$emit('dblclick', $event)" @touchend="$emit('touchend', $event)"></div>
            </div>
            <span class="row-resize-handle" @mousedown="$emit('resize-row', rowIndex + 2, $event)"></span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <footer class="sheet-status"><span>{{ statusText }}</span><span>◉ {{ user.name }}</span></footer>
</template>
