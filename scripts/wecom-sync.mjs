/**
 * 企业微信「智能表格」→ docs/sync-data.json 同步脚本(模板)
 *
 * 工作方式:
 *   1. 用企业微信自建应用的 corpid + corpsecret 换取 access_token;
 *   2. 调「文档-智能表格」接口逐表拉取记录;
 *   3. 按下方 MAPPING 把智能表格的字段名翻译成系统字段;
 *   4. 写出 docs/sync-data.json,前端打开页面时会提示导入。
 *
 * 使用前需要(由企业微信管理员操作一次):
 *   - 企业微信后台 → 应用管理 → 创建"自建应用",记下 AgentId 和 Secret;
 *   - 给应用开通「文档」接口权限,并把要同步的智能表格授权给该应用;
 *   - 在 GitHub 仓库 Settings → Secrets and variables → Actions 中添加:
 *       WECOM_CORP_ID    企业 ID(我的企业 → 企业信息 → 企业ID)
 *       WECOM_SECRET     自建应用的 Secret
 *   - 把下方 SHEETS 里的 docid / sheet_id / 字段名改成你实际表格的。
 *
 * 字段名怎么填:与智能表格里的列名完全一致即可(区分不了时在企业微信里
 * 打开表格,列头显示什么就写什么)。
 *
 * 接口文档:https://developer.work.weixin.qq.com/document/path/99907
 * (get_records 支持分页,本脚本已处理;若你的表是"文档收集表"或普通
 *  在线表格而非智能表格,接口不同,告诉维护者调整。)
 */

import { writeFileSync } from "node:fs";

const CORP_ID = process.env.WECOM_CORP_ID;
const SECRET = process.env.WECOM_SECRET;

// ======= 按实际情况修改:每个模块对应一张智能表格(或其中一个子表) =======
const SHEETS = [
  {
    module: "hazards",           // 对应系统模块:hazards | equipment | certs | fireAlarms | fireExts
    docid: "换成你的智能表格docid", // 智能表格 URL 中的 docid
    sheet_id: "换成子表id",        // 子表 sheet_id(接口 get_sheet 可列出)
    // 智能表格列名 → 系统字段
    mapping: {
      "自动编号": "id",
      "区域": "area",
      "问题描述": "desc",
      "填报人": "reporter",
      "反馈日期": "found",
      "跟进人": "owner",
      "进展状态": "status",
      "后续/备注": "note",
      "预计修复日期": "due",
      "实际修复日期": "closed"
    }
  }
  // 再加 equipment / certs / fireAlarms / fireExts 的表…
];
// =========================================================================

const API = "https://qyapi.weixin.qq.com/cgi-bin";

async function api(path, params, body) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const res = await fetch(url, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  } : undefined);
  const data = await res.json();
  if (data.errcode) throw new Error(path + " 失败: " + data.errcode + " " + data.errmsg);
  return data;
}

function cellText(v) {
  // 智能表格单元格可能是字符串、数字或富文本数组,统一转成纯文本
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(x => (x && (x.text || x.value)) || "").join("");
  if (typeof v === "object") return String(v.text || v.value || "");
  return "";
}

async function main() {
  if (!CORP_ID || !SECRET) {
    console.log("未配置 WECOM_CORP_ID / WECOM_SECRET,跳过同步。");
    return;
  }
  const { access_token } = await api("/gettoken", { corpid: CORP_ID, corpsecret: SECRET });

  const out = { generatedAt: new Date().toISOString() };
  for (const sheet of SHEETS) {
    const records = [];
    let cursor = "";
    do {
      const resp = await api("/wedoc/smartsheet/get_records", { access_token }, {
        docid: sheet.docid,
        sheet_id: sheet.sheet_id,
        limit: 100,
        cursor
      });
      for (const rec of resp.records || []) {
        const row = {};
        for (const [col, field] of Object.entries(sheet.mapping)) {
          row[field] = cellText(rec.values && rec.values[col]);
        }
        records.push(row);
      }
      cursor = resp.next_cursor || "";
      if (!resp.has_more) cursor = "";
    } while (cursor);
    out[sheet.module] = records;
    console.log(sheet.module + ": " + records.length + " 条");
  }

  writeFileSync("docs/sync-data.json", JSON.stringify(out, null, 1));
  console.log("已写出 docs/sync-data.json");
}

main().catch(e => { console.error(e); process.exit(1); });
