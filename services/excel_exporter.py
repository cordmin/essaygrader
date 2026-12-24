"""
채점 결과 및 통계 데이터 Excel 내보내기 서비스 (openpyxl 스타일링)
"""

import base64
import io
import logging
import math
import unicodedata
from typing import List, Dict, Any
from openpyxl import Workbook
from openpyxl.drawing.image import Image
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, OneCellAnchor
from openpyxl.drawing.xdr import XDRPositiveSize2D
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils.units import pixels_to_EMU

logger = logging.getLogger(__name__)

# 공통 디자인 스타일 정의
HEADER_FILL = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
HEADER_FONT = Font(name="Malgun Gothic", size=11, bold=True, color="FFFFFF")
BODY_FONT = Font(name="Malgun Gothic", size=10, color="1E293B")
ZEBRA_FILL = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
THIN_BORDER = Border(
    left=Side(style='thin', color='E2E8F0'),
    right=Side(style='thin', color='E2E8F0'),
    top=Side(style='thin', color='E2E8F0'),
    bottom=Side(style='thin', color='E2E8F0')
)


def _columns(rows: List[Dict[str, Any]]) -> List[str]:
    """행들에 등장한 순서대로 컬럼명 수집 (dict은 삽입 순서 유지)"""
    cols: Dict[str, None] = {}
    for row in rows:
        cols.update(dict.fromkeys(row))
    return list(cols)


def _scores(rows: List[Dict[str, Any]], col: str) -> List[float]:
    """숫자로 된 점수만 (보류·채점 전은 통계에서 뺀다)"""
    return [row[col] for row in rows if isinstance(row.get(col), (int, float))]


def _write_sheet(wb: Workbook, title: str, headers: List[str],
                 rows: List[List[Any]], align: Alignment) -> Any:
    """헤더 + 본문을 쓰고 얼룩말 무늬/테두리까지 입힌 시트 반환"""
    ws = wb.create_sheet(title)
    ws.append(headers)
    for row in rows:
        # openpyxl이 직접 못 쓰는 타입(list·dict 등)은 문자열로 강제
        ws.append([v if v is None or isinstance(v, (str, int, float, bool)) else str(v)
                   for v in row])

    for row_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=len(rows) + 1), 1):
        for cell in row:
            if cell.data_type == 'f':   # '= 3x + 2' 같은 답을 엑셀 계산식으로 착각하지 않게 한다
                cell.data_type = 's'
            cell.alignment = align
            cell.border = THIN_BORDER
            if row_idx == 1:
                cell.fill = HEADER_FILL
                cell.font = HEADER_FONT
            else:
                cell.font = BODY_FONT
                if row_idx % 2 == 0:
                    cell.fill = ZEBRA_FILL
    return ws


def _text_height(value: Any, col_width: float) -> int:
    """칸 너비에서 줄이 바뀐 글의 높이(픽셀). 한글은 두 칸을 차지한다"""
    lines = str(value or '').split('\n')
    return 18 * sum(max(1, math.ceil(sum(2 if unicodedata.east_asian_width(c) in 'WF' else 1 for c in line) / (col_width - 1)))
                    for line in lines)


def _place_images(ws: Any, images: Dict[str, Dict[str, Any]]) -> None:
    """수식이 든 칸에 화면에서 그려 온 그림을 얹는다. 원래 글은 찾기·복사가 되게 칸에 두고 보이지만 않게 한다"""
    for row in ws.iter_rows(min_row=2):
        found = [(cell, images[cell.value]) for cell in row if cell.value in images]
        if not found:
            continue
        height = max([img['h'] for _, img in found] + [_text_height(cell.value, ws.column_dimensions[cell.column_letter].width)
                                                       for cell in row if cell.value not in images]) + 8
        ws.row_dimensions[row[0].row].height = height * 0.75   # 픽셀 -> 포인트
        for cell, img in found:
            cell.number_format = ';;;'
            picture = Image(io.BytesIO(base64.b64decode(img['src'].split(',', 1)[1])))
            corner = AnchorMarker(col=cell.column - 1, colOff=pixels_to_EMU(4),
                                  row=cell.row - 1, rowOff=pixels_to_EMU((height - img['h']) / 2))
            picture.anchor = OneCellAnchor(_from=corner, ext=XDRPositiveSize2D(pixels_to_EMU(img['w']), pixels_to_EMU(img['h'])))
            ws.add_image(picture)


def generate_styled_excel(data: List[Dict[str, Any]], max_scores: Dict[str, float],
                          images: Dict[str, Dict[str, Any]]) -> io.BytesIO:
    """학생 채점 결과를 통계 시트와 반별 상세 시트로 만들어 돌려준다. max_scores: {'1번 문항 점수': 배점}
    images: 수식이 든 글의 그림 {글: {src, w, h}}"""
    if not data:
        raise ValueError("내보낼 데이터가 비어 있습니다.")

    columns = _columns(data)
    wb = Workbook()
    wb.remove(wb.active)

    center = Alignment(wrap_text=True, vertical='center', horizontal='center')
    left = Alignment(wrap_text=True, vertical='center')

    # 1. 종합 통계 분석 시트 생성
    if '소속' in columns and '총점' in columns:
        score_cols = [col for col in columns if col.endswith(' 점수')]

        groups: Dict[Any, List[Dict[str, Any]]] = {}
        for row in data:
            groups.setdefault(row.get('소속'), []).append(row)

        headers = ['학급(반)', '총 응시자수 (명)', '채점 끝난 학생 (명)', '최고 총점 (점)', '최저 총점 (점)', '학급 평균 점수 (점)']
        headers += [f"{col.replace(' 점수', '')} 만점 비율(%)" for col in score_cols]

        stats_rows = []
        for name in sorted(groups):
            group = groups[name]
            totals = _scores(group, '총점')
            stat_row = [name, len(group), len(totals)]
            stat_row += [max(totals), min(totals), round(sum(totals) / len(totals), 2)] if totals else ['-'] * 3
            for col in score_cols:
                scores = _scores(group, col)
                hits = sum(score == max_scores.get(col) for score in scores)
                stat_row.append(round(hits / len(scores) * 100, 1) if scores else '-')
            stats_rows.append(stat_row)

        ws_stats = _write_sheet(wb, '통계분석', headers, stats_rows, center)
        for col in ws_stats.columns:
            ws_stats.column_dimensions[col[0].column_letter].width = 20

    # 2. 학급(반)별 세부 채점 결과 시트 생성
    if '소속' in columns:
        detail_cols = [col for col in columns
                       if col != '소속' and not col.endswith(' 판독내용')]
        headers = [col.replace(' 사유', ' 채점 근거') if col.endswith(' 사유') else col
                   for col in detail_cols]

        for cls in sorted({row.get('소속') for row in data}):
            rows = [[row.get(col) for col in detail_cols]
                    for row in data if row.get('소속') == cls]
            ws = _write_sheet(wb, f"{cls}"[:30], headers, rows, left)

            for col in ws.columns:
                width = max(images[cell.value]['w'] / 7 if cell.value in images else len(str(cell.value or '')) + 3
                            for cell in col) + 2
                ws.column_dimensions[col[0].column_letter].width = min(max(width, 12), 60)
            _place_images(ws, images)
    else:
        _write_sheet(wb, '채점결과', columns,
                     [[row.get(col) for col in columns] for row in data], left)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output
