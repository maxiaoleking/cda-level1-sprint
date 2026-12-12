<div align="center">

# CDA Level 1 冲刺提分系统 `v2.0.0`

**面向 CDA 数据分析师一级认证的零依赖自托管冲刺备考工作台（官方 8 PART 考纲 · FSRS-4.5 遗忘曲线 · UWorld 级全真模考 · Obsidian 笔记联动）**

[![Syllabus](https://img.shields.io/badge/CDA%20Level%201-Official%208%20PARTs-2563EB?style=flat-square)](#-官方-8-part-考纲与题库覆盖)
[![Algorithm](https://img.shields.io/badge/SRS-FSRS--4.5%20Engine-7C3AED?style=flat-square)](#-核心能力矩阵)
[![Questions](https://img.shields.io/badge/Question%20Bank-1%2C294%20Items-16A34A?style=flat-square)](#-官方-8-part-考纲与题库覆盖)
[![Backend](https://img.shields.io/badge/Backend-Python%203%20Stdlib%20Zero--Deps-0EA5E9?style=flat-square)](#️-系统架构)
[![License](https://img.shields.io/badge/License-MIT-667085?style=flat-square)](LICENSE)

[解决什么痛点](#-解决什么痛点) · [核心能力矩阵](#-核心能力矩阵) · [8 PART 考纲覆盖](#-官方-8-part-考纲与题库覆盖) · [系统架构](#️-系统架构) · [快速开始](#-快速开始) · [验证与测试](#-验证与测试)

</div>

---

## 🎯 解决什么痛点？

> **用「官方 8 PART 权重模型 + FSRS-4.5 间隔重复 + 错因归因 + 考前速查闭环」替代低效盲刷，帮助备考者在 2–4 周冲刺期内将正确率从 50%+ 稳定拉升至 80%+ 稳过线。**

传统自建刷题工具和市面普通题库在冲刺阶段往往存在四个致命短板：
1. **错题「答对 1 次就移出」**：靠短期记忆蒙对一次即移出错题本，上考场照样反复丢分；
2. **模块划分与官方考纲权重脱节**：只按教材章节平均刷题，忽略 `PART 6 业务数据分析（25%）`、`PART 3 数据库应用（17%）`、`PART 7 报告与可视化（15%）` 等高权重得分大户，且常遗漏职业操守/法规/工具实操等必考送分题；
3. **刷题与笔记彻底割裂**：做错题只能看干巴巴的答案，无法立刻联动记忆口诀、高频易错点与口径冲突排雷；
4. **模考缺乏实战诊断**：缺少标旗待查、排除法划掉选项、单题耗时统计与考后提分处方，放弃的 0 分模考还会污染成绩趋势。

---

## ✨ 核心能力矩阵

| 模块 | 核心功能 | 对标特性 |
| :--- | :--- | :--- |
| **🎯 冲刺驾驶舱** | 官方 8 PART 权重加权的「考场就绪度评分（0–100）」、考试倒计时、今日智能冲刺队列、8 PART 掌握度×提分潜力热力矩阵（直接算出某 PART 提至 85% 可多拿几分）、错因分布、每日打卡 | Becker / Kaplan Readiness Dashboard |
| **⚡ FSRS 智能刷题** | 内置 **FSRS-4.5** 遗忘曲线（`1 忘了 / 2 模糊 / 3 记住 / 4 秒杀` 实时预览复习间隔），需连续间隔记住达标才出狱；支持 5 类错因标签（概念混淆 / 审题漏关键词 / 口径公式 / SQL语法 / 粗心）；每题自动挂接记忆口诀与易错提醒 | Anki FSRS + 粉笔错因归类 |
| **📝 全真模考** | **100 题 / 120 分钟标准全真** & **50 题 / 60 分钟工作日半程**，严格按官方 8 PART 权重抽题；支持 **标旗待查 (`F`)**、**右键/✂ 选项划掉排除**、**答题卡筛选（未答/标旗）**、**单题耗时记录**、**放弃不污染趋势**、**考后 8 PART 提分处方** | UWorld / 真实机考仿真 |
| **🔥 错题攻坚** | 按官方 8 PART / 错因标签 / FSRS 到期状态 / 高危反复错筛选，按「考纲权重 × 历史错次 × 遗忘紧急度」自动排序；支持 **📥 一键导出 Obsidian Markdown 复盘报告**（含 YAML frontmatter 与 Top 30 高危错题解析） | Obsidian 知识库双向闭环 |
| **📖 考前速查库** | 内置可检索的 **42 条高频易错点汇总**、**8 条口径差异冲突排雷表**、**12 条记忆口诀与审题锚点**、**Excel / Power BI / MySQL / 图表决策树速查** | 考前 10 分钟冲刺小抄 |

---

## 📊 官方 8 PART 考纲与题库覆盖

题库共 **1,294 题**（含 20 道原图配图题、431 道自动挂接记忆口诀/易错提示题、90 道考纲缺口专项题），严格映射至官方 8 PART 考纲：

| 考纲模块 | 官方权重 | 题库题量 | 核心覆盖范围 |
| :--- | :---: | :---: | :--- |
| **PART 1 · 数据分析概述与职业操守** | `6%` | 52 题 | 数据分析概念、EDIT / CRISP-DM / KDD / SEMMA / OSEMN / TDSP、职业道德准则、GDPR / 网安法 / 数安法 |
| **PART 2 · 数据结构** | `12%` | 204 题 | 表格结构 vs 表结构、主外键与五大完整性约束、事实表/维度表、星型/雪花/星座模型、ETL |
| **PART 3 · 数据库应用** | `17%` | 170 题 | SQL 执行顺序、WHERE/HAVING、JOIN/UNION、子查询、聚合与 MySQL DDL |
| **PART 4 · 描述性统计分析** | `10%` | 181 题 | 集中/离散趋势、偏态与峰态、经验法则/切比雪夫、卡方/t检验/Pearson、简单时间序列 |
| **PART 5 · 多维数据透视分析** | `10%` | 115 题 | OLAP vs OLTP、Excel 函数与动态透视表、Power Query（逆透视/M语言）、DAX 表达式 |
| **PART 6 · 业务数据分析** | `25%` | 419 题 | 商业分析框架、指标体系、RFM / 漏斗 / 波士顿 / 留存 / 流量 / 人货场 / 用户画像 |
| **PART 7 · 业务分析报告与可视化报表** | `15%` | 65 题 | 业务报告 vs 可视化报表对比、三类分析报告、图表决策树、BI 报表布局规范 |
| **PART 8 · 数据管理** | `5%` | 88 题 | 数据治理、DCMM 八域五级、企业级指标标准管理、数据质量评估六维度 |

---

## 🏗️ 系统架构

```
┌──────────────────────────────────────────────────────────┐
│                 浏览器（桌面端 / iPad / 手机）               │
│   app/index.html + assets/app.css + fsrs.js + app.js     │
│   - 离线本地缓存 (localStorage) + 自动云端防冲突同步          │
│   - 键盘快捷键 (A-D / Enter / F / 1-4) + 右键排除选项       │
└────────────────────────────┬─────────────────────────────┘
                             │ HTTP / JSON REST + Gzip
                             ▼
┌──────────────────────────────────────────────────────────┐
│           server/api_server.py (Python 3 标准库)          │
│   - 零第三方依赖，单进程 ThreadingHTTPServer                │
│   - 静态资源 ETag/Last-Modified 协商 + 自动 gzip 压缩       │
│   - 全局写锁 + 原子 fsync 落盘 + .prev 滚动防空覆盖备份      │
└────────────────────────────┬─────────────────────────────┘
                             │
                             ▼
            server/data.json（自动创建，不入库）
      assets/data-questions.json & data-cheatsheet.json
```

---

## 🚀 快速开始

### 1. 本地一键启动（零依赖，仅需 Python 3.8+）

```bash
git clone https://github.com/maxiaoleking/cda-level1-sprint.git
cd cda-level1-sprint
python3 server/api_server.py 8090
```

浏览器访问 `http://127.0.0.1:8090/` 即可开始使用，个人学习进度自动保存在 `server/data.json`。

### 2. Linux 服务器 systemd 常驻部署

```bash
sudo cp -r . /opt/cda-level1-sprint
sudo cp deploy/cda-sprint.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cda-sprint.service
curl http://127.0.0.1:8090/api/health
```

---

## 🧪 验证与测试

仓库内置自动化校验脚本（检查后端语法、1,294 题 Schema、8 PART 权重和=100%、配图完整性、FSRS-4.5 间隔与出狱单测）：

```bash
python3 tests/verify.py
```

---

## 📄 License

本项目基于 [MIT License](LICENSE) 开源。
