import { db } from "hatchable";
export const access="user";
export const methods=["POST"];

const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function features(y,i){
 const lag=n=>y[Math.max(0,i-n)];
 const recent=y.slice(Math.max(0,i-7),i);
 const avg=recent.length?mean(recent):lag(1);
 const prev=y.slice(Math.max(0,i-14),Math.max(0,i-7));
 const prevAvg=prev.length?mean(prev):avg;
 return [1,lag(1),lag(2),lag(3),lag(7),avg,avg-prevAvg,i/Math.max(1,y.length)];
}
function scaleFit(X){
 const m=X[0].length,mu=Array(m).fill(0),sd=Array(m).fill(1);
 for(let j=1;j<m;j++){mu[j]=mean(X.map(r=>r[j]));sd[j]=Math.sqrt(mean(X.map(r=>(r[j]-mu[j])**2)) )||1;}
 return {mu,sd};
}
function transform(x,s){return x.map((v,j)=>j===0?1:(v-s.mu[j])/s.sd[j]);}
function train(y){
 const X=[],Y=[];
 for(let i=7;i<y.length;i++){X.push(features(y,i));Y.push(y[i]);}
 const scale=scaleFit(X),Z=X.map(x=>transform(x,scale)),m=Z[0].length;
 let w=Array(m).fill(0),rate=0.025,lambda=0.08;
 const targetMean=mean(Y),targetSd=Math.sqrt(mean(Y.map(v=>(v-targetMean)**2)))||1;
 const T=Y.map(v=>(v-targetMean)/targetSd);
 for(let epoch=0;epoch<2200;epoch++){
  const grad=Array(m).fill(0);
  for(let i=0;i<Z.length;i++){const err=Z[i].reduce((s,v,j)=>s+v*w[j],0)-T[i];for(let j=0;j<m;j++)grad[j]+=err*Z[i][j];}
  for(let j=0;j<m;j++){grad[j]=grad[j]/Z.length+(j===0?0:lambda*w[j]);w[j]-=rate*grad[j];}
 }
 return {w,scale,targetMean,targetSd,features:"lag1,lag2,lag3,lag7,rolling7,momentum7,normalized_time",train_rows:Y.length};
}
function infer(y,model){
 const x=transform(features(y,y.length),model.scale);
 const z=x.reduce((s,v,j)=>s+v*model.w[j],0);
 return Math.max(0,model.targetMean+z*model.targetSd);
}
function errors(actual,pred){
 const mae=mean(actual.map((v,i)=>Math.abs(v-pred[i])));
 const rmse=Math.sqrt(mean(actual.map((v,i)=>(v-pred[i])**2)));
 const mape=mean(actual.map((v,i)=>Math.abs((v-pred[i])/Math.max(1,Math.abs(v)))))*100;
 return {mae,rmse,mape};
}
export default async function(req,res){
 const workspace=req.user.id;
 const {rows}=await db.query("SELECT observed_on,AVG(price_per_mt) AS price FROM soybean_prices WHERE user_id=$1 GROUP BY observed_on ORDER BY observed_on ASC",[workspace]);
 const data=rows.map(r=>({date:String(r.observed_on).slice(0,10),price:Number(r.price)})).filter(r=>r.price>0);
 if(data.length<45)return res.status(422).json({error:"At least 45 distinct daily observations are required to train and evaluate the lagged regression model.",observations:data.length});
 const y=data.map(x=>x.price),testN=Math.max(10,Math.min(30,Math.floor(y.length*.2))),start=y.length-testN;
 const actual=[],pred=[],naive=[];
 for(let i=start;i<y.length;i++){
  const fit=train(y.slice(0,i));
  pred.push(infer(y.slice(0,i),fit));
  naive.push(y[i-1]);actual.push(y[i]);
 }
 const ml=errors(actual,pred),baseline=errors(actual,naive),finalModel=train(y);
 const {rows:run}=await db.query(
  "INSERT INTO price_model_runs(user_id,model_name,train_observations,test_observations,mae,rmse,mape,naive_mae,selected,metrics) VALUES($1,'ridge_lag_regression',$2,$3,$4,$5,$6,$7,true,$8::jsonb) RETURNING id,created_at",
  [workspace,y.length-testN,testN,ml.mae,ml.rmse,ml.mape,baseline.mae,JSON.stringify({model:finalModel,validation:"expanding-window walk-forward",actual,predicted:pred,baseline,first_date:data[0].date,last_date:data[data.length-1].date})]
 );
 let history=y.slice(),future=[];
 for(let day=1;day<=7;day++){const price=infer(history,finalModel);future.push({day,price});history.push(price);}
 const today=new Date().toISOString().slice(0,10);
 for(let i=0;i<future.length;i++){
  const date=new Date(Date.now()+(i+1)*86400000).toISOString().slice(0,10);
  await db.query("INSERT INTO price_forecasts(user_id,model_run_id,forecast_date,predicted_price,model_name) VALUES($1,$2,$3,$4,'ridge_lag_regression') ON CONFLICT(user_id,model_run_id,forecast_date) DO NOTHING",[workspace,run[0].id,date,future[i].price]);
 }
 res.json({ok:true,model:"Regularized lag-feature regression (ridge-style gradient descent)",run_id:run[0].id,observations:data.length,training_observations:y.length-testN,test_observations:testN,metrics:{model:ml,naive_baseline:baseline,beats_naive:ml.mae<baseline.mae},future_7_day:future,latest_observation:data[data.length-1],warning:"Statistical ML prototype trained on daily averages. Validate by market/season and use human review; forecasts are not guaranteed prices."});
}