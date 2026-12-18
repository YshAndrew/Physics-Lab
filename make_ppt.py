from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.dml import MSO_THEME_COLOR
from pptx.enum.text import MSO_AUTO_SIZE

OUT = 'Physics-Lab黑客松路演.pptx'
prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)

BG = RGBColor(9, 18, 36)
PANEL = RGBColor(17, 31, 55)
PANEL2 = RGBColor(22, 42, 70)
WHITE = RGBColor(242, 247, 255)
MUTED = RGBColor(161, 183, 211)
CYAN = RGBColor(54, 211, 203)
BLUE = RGBColor(76, 145, 255)
ORANGE = RGBColor(255, 173, 86)
GREEN = RGBColor(117, 224, 160)
RED = RGBColor(255, 111, 125)

def rgb(c): return c
def add_bg(slide, accent=CYAN):
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = BG
    # top accent line
    sh = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, Inches(0.08))
    sh.fill.solid(); sh.fill.fore_color.rgb = accent; sh.line.fill.background()
    # tiny grid motif
    for x in [11.9, 12.25, 12.6, 12.95]:
        for y in [0.45, 0.8, 1.15]:
            d=slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(0.04), Inches(0.04)); d.fill.solid(); d.fill.fore_color.rgb=accent; d.line.fill.background()
def text(slide, x,y,w,h, s, size=18, color=WHITE, bold=False, align=PP_ALIGN.LEFT, font='Microsoft YaHei'):
    box=slide.shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h)); tf=box.text_frame; tf.clear(); tf.word_wrap=True; tf.margin_left=0; tf.margin_right=0; tf.margin_top=0; tf.margin_bottom=0
    p=tf.paragraphs[0]; p.alignment=align; r=p.add_run(); r.text=s; r.font.name=font; r.font.size=Pt(size); r.font.bold=bold; r.font.color.rgb=color
    return box
def title(slide, kicker, main, sub=None, accent=CYAN):
    text(slide,0.72,0.5,8,0.3,kicker.upper(),11,accent,True)
    text(slide,0.72,0.88,11.3,0.7,main,27,WHITE,True)
    if sub: text(slide,0.72,1.66,10.8,0.45,sub,12,MUTED)
def card(slide,x,y,w,h,head,body,accent=CYAN, icon=None):
    sh=slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x),Inches(y),Inches(w),Inches(h)); sh.fill.solid(); sh.fill.fore_color.rgb=PANEL; sh.line.color.rgb=RGBColor(36,61,91); sh.line.width=Pt(1)
    bar=slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x),Inches(y),Inches(0.07),Inches(h)); bar.fill.solid(); bar.fill.fore_color.rgb=accent; bar.line.fill.background()
    text(slide,x+0.22,y+0.18,w-0.4,0.3,head,15,WHITE,True)
    text(slide,x+0.22,y+0.62,w-0.42,h-0.75,body,11,MUTED,False)
def pill(slide,x,y,w,label,color=CYAN):
    sh=slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x),Inches(y),Inches(w),Inches(0.34)); sh.fill.solid(); sh.fill.fore_color.rgb=RGBColor(max(color[0]-35,0),max(color[1]-35,0),max(color[2]-35,0)); sh.line.color.rgb=color
    text(slide,x,y+0.055,w,0.2,label,10,color,True,PP_ALIGN.CENTER)
def metric(slide,x,y,num,label,color):
    text(slide,x,y,1.3,0.45,num,27,color,True)
    text(slide,x,y+0.48,1.5,0.32,label,10,MUTED)
def arrow(slide,x1,y1,x2,y2,color=CYAN):
    ln=slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2)); ln.line.color.rgb=color; ln.line.width=Pt(2.5); ln.line.end_arrowhead=True

# 1 cover
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,CYAN)
text(s,0.75,0.72,4,0.35,'HACKATHON DEMO · 2026',12,CYAN,True)
text(s,0.75,1.35,7.8,1.0,'Physics-Lab',42,WHITE,True)
text(s,0.78,2.42,7.3,0.62,'把高中力学题，变成可交互、可验证、可自学的实验。',21,MUTED,False)
pill(s,0.8,3.42,1.55,'交互式仿真',CYAN); pill(s,2.48,3.42,1.45,'AI 导师',ORANGE); pill(s,4.05,3.42,1.58,'MCP 平台',BLUE)
text(s,0.8,5.72,5.8,0.35,'浏览器直开 · 零构建 · 完全离线',13,WHITE,True)
text(s,0.8,6.28,5.8,0.25,'Matter.js · 原生 Canvas · GitHub Pages',10,MUTED)
# right visual
for i,(x,y,r,c) in enumerate([(9.0,1.35,0.56,CYAN),(10.35,2.15,0.38,ORANGE),(11.25,3.6,0.68,BLUE),(9.35,4.85,0.42,GREEN)]):
    o=s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x),Inches(y),Inches(r),Inches(r)); o.fill.solid(); o.fill.fore_color.rgb=c; o.line.color.rgb=WHITE; o.line.width=Pt(1.5)
arrow(s,9.55,1.85,10.25,2.25,CYAN); arrow(s,10.7,2.55,11.25,3.55,ORANGE); arrow(s,10.95,4.1,9.75,4.9,BLUE)
text(s,8.55,5.85,3.9,0.55,'F = ma   ·   ΣF   ·   Eₖ + Eₚ',19,WHITE,True,PP_ALIGN.CENTER)
text(s,8.55,6.42,3.9,0.22,'让公式在画布上“动起来”',10,MUTED,False,PP_ALIGN.CENTER)

# 2 pain
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,ORANGE); title(s,'01 · WHY','物理课最难的，不是公式，是“看见”','从静态题面到可验证的物理直觉',ORANGE)
card(s,0.75,2.35,3.75,2.15,'题目是静态的','受力、摩擦、张力、能量转化都藏在纸面里；学生只能背结论。',ORANGE)
card(s,4.78,2.35,3.75,2.15,'错误很难被发现','“N=mg”“力维持运动”等误区，往往要到考试才暴露。',RED)
card(s,8.81,2.35,3.75,2.15,'自学缺少反馈','没有老师在旁边追问：为什么？如果改一个参数，会发生什么？',BLUE)
arrow(s,2.6,5.05,10.65,5.05,CYAN)
text(s,0.95,5.36,11.5,0.5,'我们的回答：把“题目”搬进实验室，让学生拖、改、测、问、再验证。',20,WHITE,True,PP_ALIGN.CENTER)

# 3 product loop
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,CYAN); title(s,'02 · PRODUCT','一个闭环：搭建 → 仿真 → 讲解 → 产出','同一套场景，服务课堂演示、学生自学与实验报告',CYAN)
steps=[('01','搭建','方块 / 球 / 斜面 / 绳 / 滑轮 / 曲槽'),('02','仿真','受力箭头、FBD、轨迹、能量与图线'),('03','讲解','分步引导、概念卡、AI 三档提示'),('04','产出','自测、学习路径、HTML / CSV / PNG 报告')]
for i,(n,h,b) in enumerate(steps):
    x=0.85+i*3.12; card(s,x,2.38,2.72,2.45,h,b,[CYAN,BLUE,ORANGE,GREEN][i]); text(s,x+0.22,2.85,0.7,0.4,n,25,[CYAN,BLUE,ORANGE,GREEN][i],True)
    if i<3: arrow(s,x+2.74,3.55,x+3.0,3.55,MUTED)
# bottom mini visual
text(s,0.9,5.35,2.4,0.25,'示例：斜面滑块',11,MUTED,True)
r=s.shapes.add_shape(MSO_SHAPE.PARALLELOGRAM, Inches(1.0),Inches(5.8),Inches(3.0),Inches(0.38)); r.fill.solid(); r.fill.fore_color.rgb=PANEL2; r.line.color.rgb=CYAN
b=s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(2.25),Inches(5.15),Inches(0.58),Inches(0.55)); b.fill.solid(); b.fill.fore_color.rgb=ORANGE; b.line.color.rgb=WHITE
arrow(s,2.55,5.1,2.55,4.55,RED); text(s,2.68,4.5,0.7,0.25,'N',11,RED,True); arrow(s,2.55,5.72,3.15,6.15,BLUE); text(s,3.15,6.1,0.7,0.25,'mg',11,BLUE,True)
text(s,5.0,5.62,7.3,0.6,'参数一改，场景、受力、结论和讲解同步更新。',19,WHITE,True)

# 4 tech architecture
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,BLUE); title(s,'03 · HOW','同一颗“物理心脏”，贯穿浏览器与 AI','纯逻辑核心 + 版本化场景 + 标准化工具接口',BLUE)
# architecture blocks
card(s,0.85,2.35,3.3,1.2,'浏览器 Canvas','交互、渲染、拖拽、教学面板',CYAN)
card(s,0.85,4.0,3.3,1.2,'Node / Headless','批量扫描、回归测试、报告生成',ORANGE)
card(s,5.0,3.0,3.3,1.55,'lab-core（UMD）','单位制 · 受力分析 · 绳/滑轮约束\n序列化 schema v2 · 关系曲线',GREEN)
card(s,9.15,2.35,3.3,1.2,'AI / MCP','加载场景、查受力、施力、步进、提问',BLUE)
card(s,9.15,4.0,3.3,1.2,'插件与扩展','registerPreset / Template / Relation',ORANGE)
arrow(s,4.2,2.95,4.95,3.55,CYAN); arrow(s,4.2,4.55,4.95,3.95,ORANGE); arrow(s,8.35,3.55,9.1,2.95,GREEN); arrow(s,8.35,4.0,9.1,4.55,GREEN)
metric(s,0.95,6.2,'272','Node 断言全绿',CYAN); metric(s,3.1,6.2,'48/48','浏览器 selftest',GREEN); metric(s,5.6,6.2,'14','教学预设',ORANGE); metric(s,7.85,6.2,'40','MCP tools',BLUE)

# 5 AI + MCP
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,ORANGE); title(s,'04 · AI NATIVE','AI 不只“回答”，还能驱动实验','网页内导师 + MCP 工具，让对话变成可观察的动作',ORANGE)
card(s,0.8,2.35,3.6,2.55,'学生端：苏格拉底导师','• 讲解场景：先观察，再提问\n• 三档提示：提示 → 思路 → 解答\n• 无 Key / 断网：本地规则式兜底\n• Key 仅存浏览器本地',CYAN)
card(s,4.85,2.35,3.6,2.55,'工具端：MCP 标准接口','• load / state / inspect\n• apply / advance / curve\n• teach / ask / build_scene\n• 可被 Claude、Cursor 等调用',BLUE)
card(s,8.9,2.35,3.6,2.55,'现场效果：可验证','AI 不是给一段“看似正确”的文字，\n而是：改 μ → 施力 → 单步 → 查 ΣF →\n把结果回写到画布与报告。',GREEN)
arrow(s,4.42,3.62,4.8,3.62,ORANGE); arrow(s,8.47,3.62,8.85,3.62,ORANGE)
text(s,1.0,5.62,11.4,0.45,'核心原则：AI 可选增强，物理核心离线可用；数据最小化，不上传个人信息。',17,WHITE,True,PP_ALIGN.CENTER)

# 6 demo
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,CYAN); title(s,'05 · LIVE DEMO','3 分钟看懂：斜面滑块的一次“活”课堂','用一个经典题，展示从参数到直觉，再到自学闭环',CYAN)
demo=[('01','改参数','m=2 · θ=30° · μ=0.8\n场景与题面自动生成'),('02','看受力','N / mg / f + 正交分解\nΣF 与平衡校验'),('03','破误区','开关光滑无摩擦\nμ < tanθ，滑块开始下滑'),('04','交给 AI','自测 → 提示 → 思路 → 报告\n现场还能用 MCP 操作')]
for i,(n,h,b) in enumerate(demo):
    y=2.3+i*0.98; pill(s,0.95,y,0.55,n,[CYAN,BLUE,ORANGE,GREEN][i]); text(s,1.75,y+0.02,2.2,0.25,h,15,WHITE,True); text(s,4.1,y+0.02,7.8,0.35,b,11,MUTED)
    if i<3: arrow(s,1.22,y+0.4,1.22,y+0.83,MUTED)
# right highlight
sh=s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(9.95), Inches(5.95), Inches(2.3), Inches(0.72)); sh.fill.solid(); sh.fill.fore_color.rgb=PANEL2; sh.line.color.rgb=CYAN
text(s,10.15,6.08,1.9,0.22,'一句话记忆点',10,CYAN,True,PP_ALIGN.CENTER); text(s,10.1,6.35,2.0,0.2,'“改一个参数，验证一个直觉”',11,WHITE,True,PP_ALIGN.CENTER)

# 7 differentiation impact
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,GREEN); title(s,'06 · WHY US','不是又一个动画，而是一套“可验证的教学基础设施”','把仿真、教学、AI、报告和扩展接口放进同一个闭环',GREEN)
card(s,0.8,2.35,3.7,2.15,'vs. 静态题库','题目不再只有答案：\n参数可改、过程可看、误区可对照。',ORANGE)
card(s,4.82,2.35,3.7,2.15,'vs. 固定脚本演示','不只是播放动画：\n学生能自由搭建、测量、扫描关系。',CYAN)
card(s,8.84,2.35,3.7,2.15,'vs. 黑盒 AI','AI 的每一步都落到场景：\n可追问、可复现、可导出。',BLUE)
text(s,0.95,5.25,11.6,0.3,'影响力',11,GREEN,True)
text(s,0.95,5.62,11.6,0.52,'让“做对题”升级为“理解为什么”，让老师备课、学生自学、开发者扩展共享同一套物理语言。',20,WHITE,True)
pill(s,0.95,6.42,1.75,'离线优先',CYAN); pill(s,2.9,6.42,1.75,'课堂可投影',ORANGE); pill(s,4.85,6.42,1.75,'可扩展',BLUE); pill(s,6.8,6.42,1.75,'隐私友好',GREEN)

# 8 roadmap
s=prs.slides.add_slide(prs.slide_layouts[6]); add_bg(s,BLUE); title(s,'07 · NEXT','从黑客松 Demo，到每一间教室的实验入口','今天能演示，明天能规模化',BLUE)
road=[('NOW','可用产品','14 个教学预设 · AI 导师 · MCP · 报告导出'),('NEXT','教师共创','题目模板市场 · 手动受力图 · 课堂投影 · 任务单'),('LATER','开放平台','插件生态 · 开发者 API · 更多约束与材料模型')]
for i,(n,h,b) in enumerate(road):
    x=0.95+i*4.08; col=[CYAN,ORANGE,GREEN][i]; card(s,x,2.55,3.55,2.3,h,b,col); text(s,x+0.24,2.88,1.2,0.35,n,22,col,True)
    if i<2: arrow(s,x+3.6,3.7,x+3.98,3.7,MUTED)
text(s,0.95,5.45,8.2,0.36,'一起把物理，从“会算”带到“会做、会问、会验证”。',22,WHITE,True)
text(s,0.95,6.08,5.8,0.25,'在线体验：yshandrew.github.io/Physics-Lab/',11,CYAN,True)
text(s,9.35,5.5,2.8,0.35,'Physics-Lab',24,WHITE,True,PP_ALIGN.CENTER)
text(s,9.35,5.98,2.8,0.25,'Hack the physics classroom.',11,MUTED,False,PP_ALIGN.CENTER)

# footer slide numbers
for idx,sl in enumerate(prs.slides,1):
    text(sl,12.55,7.08,0.35,0.2,f'{idx:02d}',9,MUTED,True,PP_ALIGN.RIGHT)

prs.save(OUT)
print(OUT)
