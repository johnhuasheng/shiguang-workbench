import { FolderPlus, Search, ShieldCheck } from "lucide-react";
export default function HelpGuide({
  count,
  add,
  search,
  backup,
  close,
}: {
  count: number;
  add: () => void;
  search: () => void;
  backup: () => void;
  close: () => void;
}) {
  return (
    <div className="help-guide">
      <p className="help-intro">
        把常用资料目录放在一个入口，找文件、打开资料、记住下一步。当前已关联{" "}
        <b>{count}</b> 个目录，原文件仍在原位置。
      </p>
      <div className="help-step">
        <span>1</span>
        <div>
          <h3>先把资料文件夹加进来</h3>
          <p>
            选择已有目录后，自动建立管理条目。需要一次加多个，用右上角“一键批量添加”。
          </p>
          <button className="secondary small" onClick={add}>
            <FolderPlus size={14} />
            添加资料文件夹
          </button>
        </div>
      </div>
      <div className="help-step">
        <span>2</span>
        <div>
          <h3>找到文件，交给默认程序打开</h3>
          <p>
            顶部搜索包含子文件夹；在项目里开始搜索，默认只查该项目。Ctrl+F
            仅筛选当前文件夹这一层。点击文件名称打开，文件夹图标定位所在位置。
          </p>
          <button className="secondary small" onClick={search}>
            <Search size={14} />
            开始查找文件
          </button>
        </div>
      </div>
      <div className="help-step">
        <span>3</span>
        <div>
          <h3>把重点和下一步留在工作台</h3>
          <p>
            文件右侧“…”可编辑标签、备注；点击“保存标签与备注”后用于搜索。项目详情可填写状态、手动进度和下一步。重要管理数据可导出备份。
          </p>
          <button className="secondary small" onClick={backup}>
            <ShieldCheck size={14} />
            查看数据与备份
          </button>
        </div>
      </div>
      <section className="help-questions">
        <h3>容易混淆的几件事</h3>
        <p>
          <b>进度怎么来的？</b>
          进度由你手动填写，表示课程或项目做到了哪里。文件索引数量只是为了查找文件，两者不会自动换算。
        </p>
        <p>
          <b>草稿算保存了吗？</b>
          草稿用于防止切换或正常退出时丢编辑；点击保存后才成为正式标签和备注。导出配置只包含已保存内容。
        </p>
        <p>
          <b>最近使用记录什么？</b>只记录通过本应用成功打开的文件，不读取
          Windows 其他程序的使用历史。
        </p>
        <p>
          <b>会移动或删除原文件吗？</b>
          不会。工作台只读关联；移除条目只清管理记录，导出配置不复制原文件。原始资料请单独备份。
        </p>
      </section>
      <div className="help-shortcuts">
        <span>
          <kbd>Ctrl+K</kbd> 搜索
        </span>
        <span>
          <kbd>Ctrl+F</kbd> 当前层筛选
        </span>
        <span>
          <kbd>Alt+← / →</kbd> 后退与前进
        </span>
        <span>
          <kbd>Esc</kbd> 关闭弹窗
        </span>
      </div>
      <div className="modal-footer">
        <span>离线可用 · 无需登录</span>
        <button className="primary" onClick={close}>
          回到工作台
        </button>
      </div>
    </div>
  );
}
