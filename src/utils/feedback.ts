import { ElMessage } from 'element-plus'

/** 操作失败的轻提示：可关闭，不会瞬间消失（关闭或 8 秒后消失） */
export function showErrorToast(message: string): void {
  ElMessage({
    type: 'error',
    message,
    duration: 8000,
    showClose: true,
    grouping: true,
  })
}

/** 警告提示：可关闭，停留更久 */
export function showWarningToast(message: string): void {
  ElMessage({
    type: 'warning',
    message,
    duration: 6000,
    showClose: true,
    grouping: true,
  })
}
