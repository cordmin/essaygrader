"""
채점 결과 및 통계 데이터 Excel 내보내기 서비스 (openpyxl 스타일링)
"""

import io
import logging
from typing import List, Dict, Any
import pandas as pd
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side

logger = logging.getLogger(__name__)

def generate_styled_excel(data: List[Dict[str, Any]]) -> io.BytesIO:
    """학생 채점 결과 데이터를 통계 시트 및 반별 상세 시트로 스타일링하여 Excel 바이너리 반환"""
    if not data:
        raise ValueError("내보낼 데이터가 비어 있습니다.")

    df = pd.DataFrame(data)
    output = io.BytesIO()

    # 공통 디자인 스타일 정의
    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Malgun Gothic", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Malgun Gothic", size=10, color="1E293B")
    thin_border = Border(
        left=Side(style='thin', color='E2E8F0'),
        right=Side(style='thin', color='E2E8F0'),
        top=Side(style='thin', color='E2E8F0'),
        bottom=Side(style='thin', color='E2E8F0')
    )
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")

    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        
        # 1. 종합 통계 분석 시트 생성
        if '소속' in df.columns and '총점' in df.columns:
            df_calc = df.copy()
            df_calc['총점_숫자'] = pd.to_numeric(df_calc['총점'], errors='coerce').fillna(0)
            
            score_cols = [col for col in df_calc.columns if col.endswith(' 점수')]
            for col in score_cols:
                df_calc[col] = pd.to_numeric(df_calc[col], errors='coerce').fillna(0)
            
            max_scores = {col: df_calc[col].max() for col in score_cols}
            
            stats_summary = []
            class_groups = df_calc.groupby('소속')
            for name, group in class_groups:
                stat_row = {
                    '학급(반)': name,
                    '총 응시자수 (명)': len(group),
                    '최고 총점 (점)': group['총점_숫자'].max(),
                    '최저 총점 (점)': group['총점_숫자'].min(),
                    '학급 평균 점수 (점)': round(group['총점_숫자'].mean(), 2)
                }
                
                for col in score_cols:
                    q_name = col.replace(' 점수', '')
                    max_s = max_scores.get(col, 0)
                    if max_s > 0 and len(group) > 0:
                        pass_rate = round((group[col] == max_s).sum() / len(group) * 100, 1)
                    else:
                        pass_rate = 0.0
                    stat_row[f'{q_name} 만점통과율(%)'] = pass_rate
                    
                stats_summary.append(stat_row)
            
            df_stats = pd.DataFrame(stats_summary)
            df_stats.to_excel(writer, index=False, sheet_name='통계분석')
            ws_stats = writer.sheets['통계분석']
            
            for row_idx, row in enumerate(ws_stats.iter_rows(min_row=1, max_row=len(df_stats)+1), 1):
                for cell in row:
                    cell.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center')
                    cell.border = thin_border
                    if row_idx == 1:
                        cell.fill = header_fill
                        cell.font = header_font
                    else:
                        cell.font = body_font
                        if row_idx % 2 == 0:
                            cell.fill = zebra_fill
            
            for col in ws_stats.columns:
                column_letter = col[0].column_letter
                ws_stats.column_dimensions[column_letter].width = 20

        # 2. 학급(반)별 세부 채점 결과 시트 생성
        if '소속' in df.columns:
            classes = df['소속'].unique()
            for cls in sorted(classes):
                df_cls = df[df['소속'] == cls].copy()
                
                cols_to_drop = ['소속']
                cols_to_drop.extend([col for col in df_cls.columns if col.endswith(' 판독내용')])
                df_cls = df_cls.drop(columns=[col for col in cols_to_drop if col in df_cls.columns])
                
                rename_dict = {col: col.replace(' 사유', ' 채점 근거') for col in df_cls.columns if col.endswith(' 사유')}
                df_cls = df_cls.rename(columns=rename_dict)
                
                sheet_name = f"{cls}"[:30]
                df_cls.to_excel(writer, index=False, sheet_name=sheet_name)
                worksheet = writer.sheets[sheet_name]
                
                for row_idx, row in enumerate(worksheet.iter_rows(min_row=1, max_row=len(df_cls)+1), 1):
                    for cell in row:
                        cell.alignment = Alignment(wrap_text=True, vertical='center')
                        cell.border = thin_border
                        if row_idx == 1:
                            cell.fill = header_fill
                            cell.font = header_font
                        else:
                            cell.font = body_font
                            if row_idx % 2 == 0:
                                cell.fill = zebra_fill
                                
                for col in worksheet.columns:
                    max_length = 0
                    column_letter = col[0].column_letter
                    for cell in col:
                        val_str = str(cell.value or '')
                        if len(val_str) > max_length:
                            max_length = len(val_str)
                    adjusted_width = max_length + 5
                    if adjusted_width > 60: adjusted_width = 60
                    if adjusted_width < 12: adjusted_width = 12
                    worksheet.column_dimensions[column_letter].width = adjusted_width
        else:
            df.to_excel(writer, index=False, sheet_name='채점결과')

    output.seek(0)
    return output
