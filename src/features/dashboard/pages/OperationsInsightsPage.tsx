import { Alert, Box, Chip, CircularProgress, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { PageHeader } from '@/components/common/PageHeader';
import { operationsInsightsApi } from '@/api/endpoints/operations-insights.api';

const panelSx = { p: 2.5, borderRadius: 3, height: '100%' };

export function OperationsInsightsPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['operations-insights'],
    queryFn: operationsInsightsApi.get,
    staleTime: 5 * 60_000,
  });
  const insights = data?.data;

  return <Box>
    <PageHeader title="Dự báo vận hành" subtitle="Ước tính lượng khách và theo dõi mức tiêu thụ kho từ dữ liệu lịch sử." />
    {isLoading && <Box sx={{ display: 'grid', placeItems: 'center', p: 8 }}><CircularProgress /></Box>}
    {isError && <Alert severity="error" sx={{ mb: 2 }}>Không tải được dữ liệu dự báo. Vui lòng thử tải lại trang.</Alert>}
    {insights && <Stack spacing={2.5}>
      <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2.5}>
        <Paper variant="outlined" sx={{ ...panelSx, flex: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><EventAvailableOutlinedIcon color="primary" /><Typography variant="h6">Lượng khách dự kiến</Typography></Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Ước tính theo thứ trong tuần từ {insights.traffic.historicalAppointments.toLocaleString('vi-VN')} lịch hẹn trong 365 ngày; không tính lịch hủy hoặc khách không đến.</Typography>
          <TableContainer sx={{ mt: 1.5 }}><Table size="small"><TableHead><TableRow><TableCell>Ngày</TableCell><TableCell align="right">Khách dự kiến</TableCell><TableCell align="right">Bác sĩ đã xếp ca</TableCell></TableRow></TableHead><TableBody>
            {insights.traffic.forecast.map((day) => <TableRow key={day.date}><TableCell>{dayjs(day.date).format('ddd, DD/MM')}</TableCell><TableCell align="right">{day.expectedAppointments}</TableCell><TableCell align="right">{day.scheduledDoctors || 'Chưa có ca'}</TableCell></TableRow>)}
          </TableBody></Table></TableContainer>
          <Typography variant="subtitle2" sx={{ mt: 2 }}>Khung giờ đông trong lịch sử</Typography>
          <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>{insights.traffic.peakHours.map((slot) => <Chip key={slot.hour} size="small" variant="outlined" label={`${String(slot.hour).padStart(2, '0')}:00 · ${slot.sharePercent}%`} />)}</Stack>
        </Paper>
        <Paper variant="outlined" sx={{ ...panelSx, flex: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Inventory2OutlinedIcon color="primary" /><Typography variant="h6">Thuốc cần theo dõi</Typography></Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Tốc độ xuất kho 90 ngày gần nhất, tồn khả dụng đã trừ số lượng giữ chỗ và lô hết hạn.</Typography>
          <TableContainer sx={{ mt: 1.5, maxHeight: 530 }}><Table size="small" stickyHeader><TableHead><TableRow><TableCell>Thuốc</TableCell><TableCell align="right">Tồn khả dụng</TableCell><TableCell align="right">Còn khoảng</TableCell><TableCell align="right">Gợi ý nhập</TableCell><TableCell>Trạng thái</TableCell></TableRow></TableHead><TableBody>
            {insights.inventory.items.filter((item) => item.status !== 'OK').map((item) => <TableRow key={item.medicineId}><TableCell>{item.medicineName}<Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">Xuất {item.consumedLast90Days} {item.unit}/90 ngày</Typography></TableCell><TableCell align="right">{item.availableQuantity} {item.unit}</TableCell><TableCell align="right">{item.daysRemaining === null ? 'Chưa đủ dữ liệu' : `${item.daysRemaining} ngày`}</TableCell><TableCell align="right">{item.suggestedOrderQuantity} {item.unit}</TableCell><TableCell><Chip size="small" color={item.status === 'REORDER' ? 'error' : 'warning'} label={item.status === 'REORDER' ? 'Cần nhập' : 'Theo dõi'} /></TableCell></TableRow>)}
            {!insights.inventory.items.some((item) => item.status !== 'OK') && <TableRow><TableCell colSpan={5} align="center">Chưa có thuốc nào chạm ngưỡng nhập hoặc cần theo dõi.</TableCell></TableRow>}
          </TableBody></Table></TableContainer>
        </Paper>
      </Stack>
      <Paper variant="outlined" sx={panelSx}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><InsightsOutlinedIcon color="warning" /><Typography variant="h6">Lô thuốc sắp hết hạn</Typography></Stack>
        {insights.inventory.expiringWithin30Days.length ? <TableContainer sx={{ mt: 1 }}><Table size="small"><TableHead><TableRow><TableCell>Thuốc</TableCell><TableCell>Mã lô</TableCell><TableCell>Hạn dùng</TableCell><TableCell align="right">Số lượng còn</TableCell></TableRow></TableHead><TableBody>{insights.inventory.expiringWithin30Days.map((batch) => <TableRow key={batch.batchId}><TableCell>{batch.medicineName}</TableCell><TableCell>{batch.batchId}</TableCell><TableCell>{dayjs(batch.expiryDate).format('DD/MM/YYYY')}</TableCell><TableCell align="right">{batch.usableQuantity}</TableCell></TableRow>)}</TableBody></Table></TableContainer> : <Typography color="text.secondary" sx={{ mt: 1 }}>Không có lô thuốc còn hàng sắp hết hạn trong 30 ngày.</Typography>}
      </Paper>
      <Alert severity="info">{insights.notes.join(' ')}</Alert>
    </Stack>}
  </Box>;
}
