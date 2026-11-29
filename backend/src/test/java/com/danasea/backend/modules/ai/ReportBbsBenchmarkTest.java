package com.danasea.backend.modules.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import com.danasea.backend.modules.ai.application.ports.*;
import com.danasea.backend.modules.ai.application.usecases.*;
import com.danasea.backend.modules.ai.domain.models.*;
import com.danasea.backend.modules.service.application.api.AiCatalogReadApi.*;
import com.danasea.backend.shared.i18n.SupportedLanguage;

/** Synthetic, single-day benchmark of the production planner, not a live AI benchmark.
 * Oracle independently enumerates every subset. Shared coordinates imply 15min transit.
 * Compares primary objectives (activity count then cost), not relevance tie-breaking.
 */
class ReportBbsBenchmarkTest {
    record Job(int id, int start, int end, int cost) {}
    record Score(int count, int cost) {}
    boolean feasible(List<Job> jobs, int budget) {
        if(jobs.size()>4 || jobs.stream().mapToInt(Job::cost).sum()>budget) return false;
        var sorted=jobs.stream().sorted(Comparator.comparingInt(Job::start)).toList();
        for(int i=1;i<sorted.size();i++) if(sorted.get(i).start()<sorted.get(i-1).end()+15) return false;
        return true;
    }
    Score score(List<Job> jobs) {return new Score(jobs.size(),jobs.stream().mapToInt(Job::cost).sum());}
    boolean better(Score a, Score b) {return a.count()>b.count() || a.count()==b.count() && a.cost()<b.cost();}
    Score oracle(List<Job> jobs,int budget) {
        Score best=new Score(0,0);
        for(int mask=0;mask<(1<<jobs.size());mask++) {
            if(Integer.bitCount(mask)>4) continue;
            List<Job> subset=new ArrayList<>();
            for(int j=0;j<jobs.size();j++) if((mask&(1<<j))!=0) subset.add(jobs.get(j));
            if(feasible(subset,budget)&&better(score(subset),best)) best=score(subset);
        }
        return best;
    }
    Score greedy(List<Job> jobs,int budget) {
        List<Job> result=new ArrayList<>();
        for(Job j:jobs.stream().sorted(Comparator.comparingInt(Job::start).thenComparingInt(Job::cost).thenComparingInt(Job::id)).toList()) {
            result.add(j); if(!feasible(result,budget)) result.removeLast();
        }
        return score(result);
    }
    @Test void compareProductionPlannerWithExhaustiveAndChronologicalGreedy() throws Exception {
        var data=mock(TravelDataPort.class); var decisions=mock(DecisionModelPort.class);
        var weather=mock(TravelWeatherPort.class); var store=mock(ItineraryStorePort.class);
        when(decisions.decide(any(),any())).thenAnswer(c->DecisionResult.unavailable(c.getArgument(0),"BENCHMARK_OFFLINE"));
        when(weather.assess(any(),any())).thenReturn(new TravelWeatherPort.Assessment("NOT_REQUIRED",true,false,null,null,null));
        var planner=new PlanItineraryUseCase(new DiscoverServicesUseCase(data,decisions,weather),weather,store);
        LocalDate day=LocalDate.now(TravelContext.ZONE).plusDays(1);
        Random rng=new Random(20261128L);
        List<String> csv=new ArrayList<>(List.of("case,n,budget,bbs_count,bbs_cost,exact_count,exact_cost,greedy_count,greedy_cost,bbs_ms,feasible"));
        List<String> fixtures=new ArrayList<>(List.of("case,id,start_min,end_min,cost"));
        int matches=0, greedyMatches=0, violations=0; List<Double> times=new ArrayList<>();
        for(int c=0;c<120;c++) {
            int n=new int[]{6,10,14}[c%3], budget=150+rng.nextInt(351);
            List<Job> jobs=new ArrayList<>(); List<PublishedService> services=new ArrayList<>();
            for(int j=0;j<n;j++) {
                int start=480+15*rng.nextInt(30), end=Math.min(1080,start+30+15*rng.nextInt(9));
                Job job=new Job(j,start,end,30+10*rng.nextInt(13));jobs.add(job);
                fixtures.add(c+","+j+","+start+","+end+","+job.cost());
                var slot=new Slot(new UUID(1,j+1),day,LocalTime.ofSecondOfDay(start*60),LocalTime.ofSecondOfDay(end*60),10);
                var option=new Option(new UUID(2,j+1),"Option","PER_PERSON",BigDecimal.valueOf(job.cost()),1,BigDecimal.valueOf(job.cost()),"",List.of(slot));
                services.add(new PublishedService(new UUID(0,j+1),new UUID(3,1),"Activity "+j,"Coastal trip",null,"Water","water","Da Nang",16.1,108.2,end-start,false,null,0,List.of(option)));
            }
            when(data.search(any())).thenReturn(services);
            var context=new TravelContext("",null,BigDecimal.valueOf(budget),1,day,day,LocalTime.of(8,0),LocalTime.of(18,0),null,null,null,List.of(),15,4,false);
            if(c==0) for(int warm=0;warm<10;warm++) planner.propose(context,Set.of(),Set.of(),SupportedLanguage.VI);
            long start=System.nanoTime();
            var plan=planner.propose(context,Set.of(),Set.of(),SupportedLanguage.VI);
            double ms=(System.nanoTime()-start)/1e6; times.add(ms);
            List<Job> selected=plan.items().stream().map(i->jobs.get((int)i.serviceId().getLeastSignificantBits()-1)).toList();
            Score bbs=score(selected), exact=oracle(jobs,budget), greedy=greedy(jobs,budget);
            boolean valid=feasible(selected,budget)&&plan.totalPrice().compareTo(BigDecimal.valueOf(bbs.cost()))==0;
            if(!valid) violations++; if(bbs.equals(exact)) matches++; if(greedy.equals(exact)) greedyMatches++;
            csv.add(String.format(Locale.ROOT,"%d,%d,%d,%d,%d,%d,%d,%d,%d,%.4f,%s",c,n,budget,bbs.count(),bbs.cost(),exact.count(),exact.cost(),greedy.count(),greedy.cost(),ms,valid));
        }
        Collections.sort(times);
        String summary=String.format(Locale.ROOT,"BBS BENCHMARK | 120 synthetic cases | seed 20261128%nProduction planner; mocked data/weather/Quyet; 10 warmups%n6 / 10 / 14 candidates; one day; max 4 activities; 15min transfer%nConstraint-valid: %d/120%nBBS matches exhaustive count+cost: %d/120%nChronological greedy matches exhaustive count+cost: %d/120%nPlanner mean: %.3f ms | P50: %.3f ms | P95: %.3f ms%nTiming includes discovery and mocked ports; not live latency.%n",120-violations,matches,greedyMatches,times.stream().mapToDouble(Double::doubleValue).average().orElseThrow(),(times.get(59)+times.get(60))/2,times.get(113));
        Path out=Path.of("target/report-evidence");Files.createDirectories(out);
        Files.write(out.resolve("bbs-cases.csv"),csv);Files.write(out.resolve("bbs-fixtures.csv"),fixtures);Files.writeString(out.resolve("bbs-summary.txt"),summary);
        System.out.println(summary);
        assertThat(violations).as("independent feasibility check").isZero();
    }
}
